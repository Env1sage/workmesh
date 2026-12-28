import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createTransport } from 'nodemailer';

const TEST_MAILBOX = { SMTP_URL: 'smtp://127.0.0.1:1035', MAIL_FROM: 'WorkMesh <no-reply@workmesh.test>' };
const RESTART = 'Restart the WorkMesh API to use it.';

function save(values) {
  let text = readFileSync('.env', 'utf8');
  for (const [key, value] of Object.entries(values)) {
    text = text.replace(new RegExp(`^${key}=.*$`, 'm'), () => `${key}="${value}"`);
  }
  writeFileSync('.env', text);
}

if (process.argv.includes('--test-mailbox')) {
  save(TEST_MAILBOX);
  console.log(`Emails go to the local test mailbox again. ${RESTART}`);
  process.exit(0);
}

const terminal = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
const lines = terminal[Symbol.asyncIterator]();
async function ask(question, fallback = '', hidden = false) {
  process.stdout.write(`${question}${fallback ? ` [${fallback}]` : ''}: `);
  const write = terminal._writeToOutput;
  if (hidden) terminal._writeToOutput = () => {};
  const { value = '' } = await lines.next();
  terminal._writeToOutput = write;
  if (hidden) process.stdout.write('\n');
  return value.trim() || fallback;
}

const host = await ask('Mail server', 'smtp.gmail.com');
const port = await ask('Port', '465');
const user = await ask('Email address to send from');
const password = (await ask('App password (hidden while you type)', '', true)).replace(/\s/g, '');
terminal.close();
if (!user.includes('@') || !password) {
  console.error('An email address and an app password are both needed. Nothing changed.');
  process.exit(1);
}

const local = ['127.0.0.1', 'localhost'].includes(host);
const url = `${port === '465' ? 'smtps' : 'smtp'}://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}${port === '465' || local ? '' : '?requireTLS=true'}`;
const from = `WorkMesh <${user}>`;
try {
  const transport = createTransport({ url, connectionTimeout: 15_000 });
  await transport.verify();
  await transport.sendMail({ from, to: user, subject: 'WorkMesh email is working', text: 'WorkMesh can now send sign-in links and alerts from this address.' });
} catch (error) {
  console.error(error.code === 'EAUTH' ? 'The mail server refused that address or app password.' : `Could not send through ${host} (${error.code ?? 'unknown error'}).`);
  console.error('Nothing changed.');
  process.exit(1);
}
save({ SMTP_URL: url, MAIL_FROM: from });
console.log(`Sent a test email to ${user}. ${RESTART}`);
