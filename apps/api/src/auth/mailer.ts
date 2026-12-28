import { Injectable, Logger } from '@nestjs/common';
import { createTransport, type SendMailOptions } from 'nodemailer';
import { env } from '../common/env.js';

const isLocal = ['127.0.0.1', 'localhost'].includes(new URL(env.SMTP_URL).hostname);

@Injectable()
export class Mailer {
  private readonly logger = new Logger(Mailer.name);
  private readonly transport = createTransport({ url: env.SMTP_URL, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000 });

  async sendSignInLink(to: string, url: string, place: string) {
    await this.send(
      to,
      `Sign in to ${place}`,
      `Open this link to sign in to ${place}:\n\n${url}\n\nIt works once and expires in 15 minutes. If you did not ask for it, ignore this email.`,
    );
  }

  /** Sends a person's own email as written. Throws if the mail server refuses it. */
  async post(message: SendMailOptions & { envelope: { from: string; to: string[] } }) {
    const to = isLocal ? message.envelope.to : message.envelope.to.filter((address) => !address.endsWith('.test'));
    if (to.length) await this.transport.sendMail({ ...message, envelope: { ...message.envelope, to } });
  }

  async send(to: string, subject: string, text: string) {
    // Placeholder people have .test addresses. A real mail server would bounce every one of them.
    if (!isLocal && to.endsWith('.test')) {
      this.logger.warn('Skipped an email to a placeholder address.');
      return;
    }
    await this.transport.sendMail({ from: env.MAIL_FROM, to, subject, text });
  }
}
