import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { getLocalDirectory, startMongoReplica } from '../scripts/mongo-replica.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import {
  connectDatabase, disconnectDatabase, initializeAuthIndexes, isDatabaseConnected, isDatabaseReady,
} from '../src/config/database.js';
import { readConfig } from '../src/config/env.js';
import { Session } from '../src/models/session.js';
import { User } from '../src/models/user.js';

const origin = 'http://127.0.0.1:5173';
const credentials = { email: 'fixture@example.test', password: 'Test-only long passphrase!' };
let local;
let dbPath;
let mongo;
let fixture;

before(async () => {
  local = await getLocalDirectory();
  dbPath = await mkdtemp(join(local, 'mongo-test-'));
  mongo = await startMongoReplica({ dbPath, name: 'findit-test', database: 'findit_test' });
  await connectDatabase(mongo.uri);
  await initializeAuthIndexes();
  fixture = await User.create({
    displayName: 'FindIt Tester',
    email: credentials.email,
    passwordHash: await hashPassword(credentials.password),
  });
});

after(async () => {
  try {
    await disconnectDatabase();
  } finally {
    await mongo?.stop();
    if (dbPath) {
      const resolved = await realpath(dbPath);
      assert.equal(dirname(resolved), local);
      assert.match(basename(resolved), /^mongo-test-[A-Za-z\d]+$/);
      await rm(resolved, { recursive: true, force: true, maxRetries: 4 });
    }
  }
});

async function startApi(t, options = {}) {
  const server = createApp({ isDatabaseConnected, isDatabaseReady, ...options }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;

  return (path, { method = 'GET', body, cookie, headers = {} } = {}) => {
    const requestHeaders = new Headers({
      ...(method === 'POST' && { Origin: options.trustedOrigin || origin }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(cookie && { Cookie: cookie }),
    });
    for (const [name, value] of Object.entries(headers)) {
      if (value === undefined) requestHeaders.delete(name);
      else requestHeaders.set(name, value);
    }
    return fetch(`${base}${path}`, {
      method,
      headers: requestHeaders,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  };
}

const register = (api, body) => api('/auth/register', { method: 'POST', body });
const login = (api, body = credentials, cookie) => api('/auth/login', { method: 'POST', body, cookie });
const logout = (api, cookie) => api('/auth/logout', { method: 'POST', cookie });

function cookieFrom(response) {
  const cookie = response.headers.get('set-cookie');
  assert.ok(cookie);
  return cookie.split(';', 1)[0];
}

function tokenDigest(cookie) {
  return createHash('sha256').update(cookie.split('=', 2)[1]).digest('hex');
}

async function assertError(response, status, code) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const payload = await response.json();
  assert.equal(payload.error.code, code);
  return payload.error;
}

async function assertAccount(response, status, expected) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { data } = await response.json();
  const { id, ...profile } = data;
  assert.match(id, /^[0-9a-f]{24}$/);
  assert.deepEqual(profile, expected);
  return id;
}

test('registers a normalized regular user and stores a salted password hash only', async (t) => {
  const api = await startApi(t);
  const response = await register(api, { ...credentials, displayName: '  New Student  ', email: ' NEW@EXAMPLE.TEST ' });
  assert.equal(response.headers.get('set-cookie'), null);
  const id = await assertAccount(response, 201, { displayName: 'New Student', email: 'new@example.test', role: 'user' });
  const user = await User.findById(id).lean();
  assert.equal(user.passwordHash, undefined);
  const stored = await User.findById(id).select('+passwordHash').lean();
  assert.match(stored.passwordHash, /^scrypt-v1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  const seeded = await User.findById(fixture.id).select('+passwordHash').lean();
  assert.notEqual(stored.passwordHash, seeded.passwordHash);
  assert.equal(stored.password, undefined);
});

test('rejects invalid registration fields and administrator injection without echoing values', async (t) => {
  const api = await startApi(t);
  const errors = await assertError(await register(api, { displayName: 'x', email: 'a@.test', password: 'secret' }), 400, 'VALIDATION_ERROR');
  assert.deepEqual(errors.details.map(({ field }) => field).sort(), ['displayName', 'email', 'password']);
  assert.doesNotMatch(JSON.stringify(errors), /secret/);

  const email = 'injected-admin@example.test';
  await assertError(await register(api, { ...credentials, email, displayName: 'Injected', role: 'admin' }), 400, 'VALIDATION_ERROR');
  assert.equal(await User.exists({ email }), null);
  await assertError(await register(api, { ...credentials, email, displayName: 'Student', password: '\uD800'.repeat(12) }), 400, 'VALIDATION_ERROR');
});

test('rejects invalid login types, unknown query fields and malformed or oversized bodies', async (t) => {
  const api = await startApi(t);
  await assertError(await login(api, { ...credentials, email: { address: credentials.email } }), 400, 'VALIDATION_ERROR');
  await assertError(await login(api, '{'), 400, 'VALIDATION_ERROR');
  await assertError(await login(api, { ...credentials, password: 'a'.repeat(17 * 1024) }), 413, 'PAYLOAD_TOO_LARGE');
  await assertError(await api('/auth/login', { method: 'POST', body: 'not json', headers: { 'Content-Type': 'text/plain' } }), 415, 'UNSUPPORTED_MEDIA_TYPE');
  await assertError(await api('/auth/me?role=admin'), 400, 'VALIDATION_ERROR');
});

test('returns a conflict for an existing normalized email address', async (t) => {
  const api = await startApi(t);
  await assertError(await register(api, { ...credentials, displayName: 'Duplicate', email: ' FIXTURE@EXAMPLE.TEST ' }), 409, 'CONFLICT');
  assert.equal(await User.countDocuments({ email: credentials.email }), 1);
});

test('a MongoDB unique index permits exactly one concurrent registration', async (t) => {
  const api = await startApi(t);
  const body = { ...credentials, displayName: 'Concurrent Student', email: 'race@example.test' };
  const results = await Promise.all([register(api, body), register(api, { ...body, email: ' RACE@EXAMPLE.TEST ' })]);
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 409]);
  await assertError(results.find(({ status }) => status === 409), 409, 'CONFLICT');
  assert.equal(await User.countDocuments({ email: body.email }), 1);
});

test('login sets an opaque cookie and current-user responses expose only the account fields', async (t) => {
  const api = await startApi(t);
  const signedIn = await login(api, { ...credentials, email: ' FIXTURE@EXAMPLE.TEST ' });
  const header = signedIn.headers.get('set-cookie');
  assert.match(header, /^findit_session=[A-Za-z\d_-]{43};/);
  assert.match(header, /HttpOnly/i);
  assert.match(header, /SameSite=Lax/i);
  assert.match(header, /Max-Age=86400/i);
  assert.doesNotMatch(header, /\bDomain=/i);

  const profile = { displayName: fixture.displayName, email: credentials.email, role: 'user' };
  assert.equal(await assertAccount(signedIn, 200, profile), fixture.id);
  const cookie = cookieFrom(signedIn);
  const stored = await Session.collection.findOne({ tokenDigest: tokenDigest(cookie) });
  assert.equal(stored.user.toString(), fixture.id);
  assert.deepEqual(Object.keys(stored).sort(), ['__v', '_id', 'createdAt', 'expiresAt', 'tokenDigest', 'updatedAt', 'user']);
  assert.equal(await assertAccount(await api('/auth/me', { cookie }), 200, profile), fixture.id);
});

test('wrong passwords and missing accounts return a generic credentials error', async (t) => {
  const api = await startApi(t);
  const [wrong, missing] = await Promise.all([
    login(api, { ...credentials, password: 'Wrong' }), login(api, { ...credentials, email: 'missing@example.test' }),
  ]);
  assert.equal(wrong.headers.get('set-cookie'), null);
  assert.equal(missing.headers.get('set-cookie'), null);
  assert.deepEqual(await assertError(wrong, 401, 'INVALID_CREDENTIALS'), await assertError(missing, 401, 'INVALID_CREDENTIALS'));
});

test('a malformed stored password hash cannot create a session or leak hash data', async (t) => {
  const api = await startApi(t);
  const email = 'malformed-hash@example.test';
  const user = await User.create({ displayName: 'Malformed hash fixture', email, passwordHash: 'scrypt-v1$invalid' });
  const denied = await login(api, { ...credentials, email });

  assert.equal(denied.headers.get('set-cookie'), null);
  assert.deepEqual(await assertError(denied, 401, 'INVALID_CREDENTIALS'), {
    code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.',
  });
  assert.equal(await Session.exists({ user: user._id }), null);
});

test('missing, malformed, unknown, tampered and duplicate session cookies are unauthorized', async (t) => {
  const api = await startApi(t);
  const cookie = cookieFrom(await login(api));
  const [name, token] = cookie.split('=', 2);
  const tampered = `${token.startsWith('A') ? 'B' : 'A'}${token.slice(1)}`;
  for (const candidate of [undefined, `${name}=bad`, `${name}=${randomBytes(32).toString('base64url')}`, `${name}=${tampered}`, `${cookie}; ${cookie}`]) {
    await assertError(await api('/auth/me', { cookie: candidate }), 401, 'UNAUTHENTICATED');
  }
});

test('expired sessions are rejected on request and carry a database TTL index', async (t) => {
  const api = await startApi(t);
  const cookie = cookieFrom(await login(api));
  const result = await Session.updateOne({ tokenDigest: tokenDigest(cookie) }, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal(result.matchedCount, 1);
  await assertError(await api('/auth/me', { cookie }), 401, 'UNAUTHENTICATED');
  assert.ok((await Session.listIndexes()).some(({ key, expireAfterSeconds }) => key.expiresAt === 1 && expireAfterSeconds === 0));
});

test('re-login rotates the current session and logout revokes the replacement', async (t) => {
  const api = await startApi(t);
  const previous = cookieFrom(await login(api));
  const current = cookieFrom(await login(api, credentials, previous));
  assert.notEqual(current, previous);
  await assertError(await api('/auth/me', { cookie: previous }), 401, 'UNAUTHENTICATED');
  assert.equal((await api('/auth/me', { cookie: current })).status, 200);

  const response = await logout(api, current);
  assert.equal(response.status, 204);
  assert.match(response.headers.get('set-cookie'), /^findit_session=;.*Expires=Thu, 01 Jan 1970/);
  assert.equal(await Session.exists({ tokenDigest: tokenDigest(current) }), null);
  await assertError(await api('/auth/me', { cookie: current }), 401, 'UNAUTHENTICATED');
  assert.equal((await logout(api, current)).status, 204);
  assert.equal((await logout(api)).status, 204);
});

test('admin route rejects anonymous and regular users and reads role changes from MongoDB', async (t) => {
  const api = await startApi(t);
  await assertError(await api('/auth/admin-check'), 401, 'UNAUTHENTICATED');
  const cookie = cookieFrom(await login(api));
  await assertError(await api('/auth/admin-check', { cookie }), 403, 'FORBIDDEN');
  try {
    await User.updateOne({ _id: fixture.id }, { role: 'admin' });
    assert.equal((await api('/auth/admin-check', { cookie })).status, 204);
  } finally {
    await User.updateOne({ _id: fixture.id }, { role: 'user' });
  }
  await assertError(await api('/auth/admin-check', { cookie }), 403, 'FORBIDDEN');
});

test('auth mutations reject foreign or missing origins and allow the exact Referer fallback', async (t) => {
  const api = await startApi(t);
  await assertError(await api('/auth/register', { method: 'POST', body: {}, headers: { Origin: 'http://127.0.0.1:5174' } }), 403, 'FORBIDDEN');
  await assertError(await api('/auth/login', { method: 'POST', body: credentials, headers: { Origin: undefined } }), 403, 'FORBIDDEN');
  await assertError(await api('/auth/login', { method: 'POST', body: credentials, headers: { Origin: 'null', Referer: `${origin}/` } }), 403, 'FORBIDDEN');
  await assertError(await api('/auth/login', { method: 'POST', body: credentials, headers: { Origin: undefined, Referer: 'https://outside.example.test/' } }), 403, 'FORBIDDEN');
  await assertError(await api('/auth/login', { method: 'POST', body: credentials, headers: { 'Sec-Fetch-Site': 'cross-site' } }), 403, 'FORBIDDEN');
  const signedIn = await api('/auth/login', { method: 'POST', body: credentials, headers: { Origin: undefined, Referer: `${origin}/account` } });
  const cookie = cookieFrom(signedIn);
  await assertError(await api('/auth/logout', { method: 'POST', cookie, headers: { Origin: 'https://example.test' } }), 403, 'FORBIDDEN');
  assert.equal((await api('/auth/me', { cookie })).status, 200);
});

test('HTTPS configuration uses a Secure host-only cookie and refuses insecure production settings', async (t) => {
  assert.throws(() => readConfig({ NODE_ENV: 'production' }), /HTTPS/);
  assert.throws(() => readConfig({ HOST: '0.0.0.0' }), /HTTPS/);
  assert.throws(() => readConfig({ APP_ORIGIN: `${origin}/` }), /no path/);
  const config = readConfig({ NODE_ENV: 'production', APP_ORIGIN: 'https://findit.example.test' });
  const api = await startApi(t, config);
  const response = await login(api);
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /^__Host-findit_session=/);
  assert.match(cookie, /; Secure/);
  assert.match(cookie, /; HttpOnly/);
  assert.match(cookie, /; Path=\//);
  assert.doesNotMatch(cookie, /\bDomain=/i);
});

test('registration and login enforce independent per-IP rate limits', async (t) => {
  const api = await startApi(t);
  for (const [route, maximum] of [['register', 10], ['login', 20]]) {
    for (let index = 0; index < maximum; index++) {
      await assertError(await api(`/auth/${route}`, { method: 'POST', body: {} }), 400, 'VALIDATION_ERROR');
    }
    const blocked = await api(`/auth/${route}`, { method: 'POST', body: {} });
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    await assertError(blocked, 429, 'RATE_LIMITED');
  }
});

test('a writable single-member replica set persists user and session data across app and driver reconnects', async (t) => {
  const hello = await mongoose.connection.db.command({ hello: 1 });
  assert.equal(hello.setName, 'findit-test');
  assert.equal(hello.isWritablePrimary, true);
  t.diagnostic(`MongoDB ${mongo.version}, replica set ${hello.setName}, writable primary`);

  const first = await startApi(t);
  assert.equal((await first('/ready')).status, 200);
  const cookie = cookieFrom(await login(first));
  await disconnectDatabase();
  await assertError(await first('/auth/me', { cookie }), 503, 'DATABASE_UNAVAILABLE');
  await connectDatabase(mongo.uri);
  await initializeAuthIndexes();
  const second = await startApi(t);
  assert.equal((await second('/ready')).status, 200);
  assert.equal(await assertAccount(await second('/auth/me', { cookie }), 200, {
    displayName: fixture.displayName, email: credentials.email, role: 'user',
  }), fixture.id);
});
