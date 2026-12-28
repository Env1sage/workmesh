import { afterEach, describe, expect, it, vi } from 'vitest';

const sendMail = vi.fn(async (_message: { to: string; subject: string }) => {});
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail }) }));

async function mailer(smtpUrl: string) {
  vi.resetModules();
  vi.stubEnv('SMTP_URL', smtpUrl);
  const { Mailer } = await import('../src/auth/mailer.js');
  return new Mailer();
}

afterEach(() => {
  vi.unstubAllEnvs();
  sendMail.mockClear();
});

describe('email', () => {
  it('sends_placeholder_addresses_to_the_local_test_mailbox', async () => {
    await (await mailer('smtp://127.0.0.1:1035')).send('achal@workmesh.test', 'Hi', 'Hello');
    expect(sendMail).toHaveBeenCalledOnce();
  });
  it('never_sends_placeholder_addresses_to_a_real_mail_server', async () => {
    await (await mailer('smtps://user:pass@smtp.example.com:465')).send('achal@workmesh.test', 'Hi', 'Hello');
    expect(sendMail).not.toHaveBeenCalled();
  });
  it('sends_real_addresses_to_a_real_mail_server', async () => {
    await (await mailer('smtps://user:pass@smtp.example.com:465')).send('someone@example.com', 'Hi', 'Hello');
    expect(sendMail).toHaveBeenCalledOnce();
  });
  it('names_the_agency_in_a_clients_sign_in_email', async () => {
    await (await mailer('smtp://127.0.0.1:1035')).sendSignInLink('a@example.com', 'http://x', 'Cranberry Design Studio');
    expect(sendMail.mock.calls[0]![0].subject).toBe('Sign in to Cranberry Design Studio');
  });
});
