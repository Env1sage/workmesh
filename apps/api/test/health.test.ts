import { afterAll, describe, expect, it } from 'vitest';
import { startApi } from './harness.js';

const { app, call } = await startApi({});
afterAll(() => app.close());

describe('health check', () => {
  it('answers_without_signing_in_and_gives_nothing_away', async () => {
    const { body } = await call('nobody', 'get', 'health').expect(200);
    expect(body).toEqual({ ok: true });
  });
});
