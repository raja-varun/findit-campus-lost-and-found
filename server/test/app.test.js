import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

async function startApi(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}/api/v1`;
}

test('liveness is available without a database and readiness reports 503', async (t) => {
  const url = await startApi(t);
  const live = await fetch(`${url}/health`);
  assert.equal(live.status, 200);
  assert.equal(live.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await live.json(), { data: { status: 'ok' } });

  const ready = await fetch(`${url}/ready`);
  assert.equal(ready.status, 503);
  assert.deepEqual(await ready.json(), {
    error: { code: 'DATABASE_UNAVAILABLE', message: 'Database is unavailable.' },
  });
});

test('readiness returns 200 when the database probe succeeds', async (t) => {
  const url = await startApi(t, { isDatabaseReady: async () => true });
  const response = await fetch(`${url}/ready`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: { status: 'ready' } });
});

test('unknown routes and unexpected errors use the API error envelope', async (t) => {
  const url = await startApi(t, { isDatabaseReady: async () => { throw new Error('Private detail'); } });
  const missing = await fetch(`${url}/unknown`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: { code: 'NOT_FOUND', message: 'Route not found.' } });

  const failed = await fetch(`${url}/ready`);
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), {
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
  });
});
