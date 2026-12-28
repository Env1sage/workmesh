import { execFileSync } from 'node:child_process';
import pg from 'pg';

async function dropTestDatabases(admin: pg.Client) {
  const { rows } = await admin.query<{ datname: string }>("SELECT datname FROM pg_database WHERE datname LIKE 'workmesh\\_test%'");
  for (const { datname } of rows) await admin.query(`DROP DATABASE ${pg.escapeIdentifier(datname)} WITH (FORCE)`);
}

/** Migrates one empty database. Each test file then works in its own copy of it. */
export default async function setup() {
  process.loadEnvFile('.env');
  const testUrl = process.env.TEST_DATABASE_URL ?? '';
  if (!testUrl.endsWith('/workmesh_test')) throw new Error('TEST_DATABASE_URL must point at workmesh_test');
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await admin.connect();
  await dropTestDatabases(admin);
  await admin.query('CREATE DATABASE workmesh_test');
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: 'pipe',
  });
  return async () => {
    await dropTestDatabases(admin);
    await admin.end();
  };
}
