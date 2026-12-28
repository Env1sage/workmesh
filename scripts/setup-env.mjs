import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';

if (existsSync('.env') || existsSync('apps/api/.env')) {
  console.log('.env already exists; nothing changed.');
  process.exit(0);
}
const password = randomBytes(24).toString('hex');
const url = (db) => `postgresql://workmesh:${password}@127.0.0.1:5440/${db}`;
writeFileSync('.env', `POSTGRES_PASSWORD=${password}\n`);
writeFileSync(
  'apps/api/.env',
  [
    `DATABASE_URL=${url('workmesh')}`,
    `TEST_DATABASE_URL=${url('workmesh_test')}`,
    'WEB_ORIGIN=http://localhost:3200',
    'SMTP_URL=smtp://127.0.0.1:1035',
    'MAIL_FROM=WorkMesh <no-reply@workmesh.test>',
    'PORT=4200',
    `DATA_KEY=${randomBytes(32).toString('base64')}`,
    '',
  ].join('\n'),
);
console.log('Wrote .env and apps/api/.env');
