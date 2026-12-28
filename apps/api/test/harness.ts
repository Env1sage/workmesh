import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Role } from '@workmesh/contracts';
import request from 'supertest';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { Mailer } from '../src/auth/mailer.js';
import { Db } from '../src/common/db.js';

export const ORIGIN = 'http://localhost:3200';
type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

/** A running API with an empty database, and one signed-in person per role given. */
export async function startApi(roles: Record<string, Role>) {
  let token = '';
  const letters: { to: string; subject: string; text: string }[] = [];
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Mailer)
    .useValue({
      sendSignInLink: async (_: string, url: string) => { token = url.split('#')[1]!; },
      send: async (to: string, subject: string, text: string) => void letters.push({ to, subject, text }),
      post: async () => undefined,
    })
    .compile();
  const app: INestApplication = module.createNestApplication();
  await app.init();
  const db = app.get(Db);
  const ids: Record<string, string> = {};
  const cookies: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const signIn = async (name: string) => {
    token = '';
    await http().post('/auth/links').set('origin', ORIGIN).send({ email: `${name}@agency.test` }).expect(202);
    await vi.waitUntil(() => token);
    const response = await http().post('/auth/sessions').set('origin', ORIGIN).send({ token }).expect(201);
    cookies[name] = String(response.headers['set-cookie']).split(';')[0]!;
  };
  for (const [name, role] of Object.entries(roles)) {
    ids[name] = (await db.person.create({ data: { name, role, email: `${name}@agency.test` } })).id;
    await signIn(name);
  }
  return {
    app, db, ids, letters, signIn,
    call: (who: string, method: Method, path: string, body?: object) =>
      http()[method](`/${path}`).set('origin', ORIGIN).set('cookie', cookies[who] ?? '').send(body),
    upload: (who: string, path: string, name: string, content: string | Buffer = 'content') =>
      http().post(`/${path}`).set('origin', ORIGIN).set('cookie', cookies[who] ?? '').attach('files', Buffer.isBuffer(content) ? content : Buffer.from(content), name),
  };
}
