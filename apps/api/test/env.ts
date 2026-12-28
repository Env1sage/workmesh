import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';

process.loadEnvFile('.env');
const url = new URL(process.env.TEST_DATABASE_URL!);
const name = `workmesh_test_${randomBytes(6).toString('hex')}`;
const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(name)} TEMPLATE workmesh_test`);
await admin.end();
url.pathname = `/${name}`;
process.env.DATABASE_URL = url.href;
process.env.UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'workmesh-designs-'));
process.env.DATA_KEY = randomBytes(32).toString('base64');
