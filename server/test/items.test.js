import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readdir, realpath, rm, utimes, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { getLocalDirectory, startMongoReplica } from '../scripts/mongo-replica.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import { connectDatabase, disconnectDatabase, initializeAuthIndexes, initializeItemIndexes, isDatabaseConnected, isDatabaseReady } from '../src/config/database.js';
import { reconcileImages } from '../src/items/images.js';
import { Claim } from '../src/models/claim.js';
import { Item, MAX_IMAGE_BYTES } from '../src/models/item.js';
import { User } from '../src/models/user.js';

const origin = 'http://127.0.0.1:5173';
const report = { kind: 'lost', title: 'Green notebook', description: 'A green notebook with lined pages.', category: 'books', location: 'Library', occurredOn: '2025-02-03' };
let local, root, uploadDirectory, mongo, server, base, owner, other, ownerCookie, otherCookie, png;

async function api(path, { method = 'GET', cookie, body, requestOrigin = origin } = {}) {
  const multipart = body instanceof FormData;
  return fetch(base + path, {
    method,
    headers: { Origin: requestOrigin, ...(cookie && { Cookie: cookie }), ...(body && !multipart && { 'Content-Type': 'application/json' }) },
    body: multipart || !body ? body : JSON.stringify(body),
  });
}

async function read(response, status) {
  const payload = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  return payload;
}

async function create(fields = {}) {
  return (await read(await api('/items', { method: 'POST', cookie: ownerCookie, body: { ...report, ...fields } }), 201)).data;
}

function multipart(bytes, type, filename = 'upload.png') {
  const form = new FormData();
  form.append('image', new Blob([bytes], { type }), filename);
  return form;
}

function upload(id, body = multipart(png, 'image/png'), cookie = ownerCookie) {
  return api(`/items/${id}/image`, { method: 'PUT', cookie, body });
}

before(async () => {
  local = await getLocalDirectory();
  root = await mkdtemp(join(local, 'items-test-'));
  uploadDirectory = join(root, 'uploads');
  mongo = await startMongoReplica({ dbPath: join(root, 'db'), name: 'findit-items', database: 'findit_items' });
  await connectDatabase(mongo.uri);
  await Promise.all([initializeAuthIndexes(), initializeItemIndexes()]);
  const password = 'Fixture account only!';
  const passwordHash = await hashPassword(password);
  owner = await User.create({ displayName: 'Reporter', email: 'reporter@example.test', passwordHash });
  other = await User.create({ displayName: 'Other student', email: 'other@example.test', passwordHash, role: 'admin' });
  server = createApp({ isDatabaseConnected, isDatabaseReady, uploadDirectory }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  async function signIn(email) {
    const response = await api('/auth/login', { method: 'POST', body: { email, password } });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  [ownerCookie, otherCookie] = await Promise.all([signIn(owner.email), signIn(other.email)]);
  png = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#43726e' } }).png().toBuffer();
});

after(async () => {
  try {
    if (server) await new Promise((done) => server.close(done));
    await disconnectDatabase();
  } finally {
    await mongo?.stop();
    if (root) {
      const resolved = await realpath(root);
      assert.equal(dirname(resolved), local);
      assert.match(basename(resolved), /^items-test-[A-Za-z\d]+$/);
      await rm(resolved, { recursive: true, force: true, maxRetries: 4 });
    }
  }
});

test('creates lost and found reports with server-owned defaults and a public field allowlist', async () => {
  const lost = await create({ title: '  Green notebook  ' });
  const found = await create({ kind: 'found', title: 'Found blue bag', category: 'bags' });
  assert.equal(lost.title, report.title);
  assert.equal(found.kind, 'found');
  assert.equal(found.status, 'open');
  assert.equal(found.image, null);
  assert.equal((await Item.findById(found.id)).reporter.toString(), owner.id);
  const { data } = await read(await api(`/items/${found.id}`), 200);
  assert.deepEqual(Object.keys(data).sort(), ['category', 'createdAt', 'description', 'id', 'image', 'kind', 'location', 'occurredOn', 'recoveredAt', 'status', 'title', 'updatedAt']);
});

test('validates create, update, identifiers, search bounds and authentication', async () => {
  const item = await create();
  assert.equal((await read(await api('/items', { method: 'POST', body: report }), 401)).error.code, 'UNAUTHENTICATED');
  assert.equal((await api('/me/items')).status, 401);
  assert.equal((await api('/items', { method: 'POST', cookie: ownerCookie, requestOrigin: 'https://other.test', body: report })).status, 403);
  for (const overrides of [{ reporter: other.id }, { role: 'admin' }, { occurredOn: '2025-02-30' }, { occurredOn: '9999-01-01' }, { status: 'recovered' }, { title: [] }, { category: 'unknown' }]) {
    await read(await api('/items', { method: 'POST', cookie: ownerCookie, body: { ...report, ...overrides } }), 400);
  }
  await read(await api(`/items/${item.id}`, { method: 'PATCH', cookie: ownerCookie, body: { kind: 'found' } }), 400);
  await read(await api(`/items/${item.id}`, { method: 'PATCH', cookie: ownerCookie, body: {} }), 400);
  await read(await api('/items/invalid'), 400);
  for (const query of ['q=a&q=b', 'limit=51', 'page=101', 'location[$ne]=x', 'status=hidden', 'from=2025-02-29', 'from=2025-02-04&to=2025-02-03']) {
    await read(await api(`/items?${query}`), 400);
  }
});

test('scopes updates, withdrawal and owner listings by reporter even for another admin', async () => {
  const item = await create();
  await read(await api(`/items/${item.id}`, { method: 'PATCH', cookie: otherCookie, body: { title: 'Forbidden edit' } }), 404);
  await read(await api(`/items/${item.id}`, { method: 'DELETE', cookie: otherCookie }), 404);
  await read(await api(`/me/items/${item.id}`, { cookie: otherCookie }), 404);
  assert.equal((await read(await api('/me/items', { cookie: otherCookie }), 200)).data.length, 0);
  assert.ok((await read(await api('/me/items', { cookie: ownerCookie }), 200)).data.some(({ id }) => id === item.id));
  const edited = await read(await api(`/items/${item.id}`, { method: 'PATCH', cookie: ownerCookie, body: { title: 'Updated notebook' } }), 200);
  assert.equal(edited.data.title, 'Updated notebook');
  assert.equal((await api(`/items/${item.id}`, { method: 'DELETE', cookie: ownerCookie })).status, 204);
  assert.equal((await api(`/items/${item.id}`, { method: 'DELETE', cookie: ownerCookie })).status, 204);
  await read(await api(`/items/${item.id}`), 404);
  assert.ok((await read(await api(`/me/items/${item.id}`, { cookie: ownerCookie }), 200)).data.withdrawnAt);
});

test('composes literal keyword, type, category, location, date and status filters with stable pagination', async () => {
  const common = { ...report, kind: 'found', reporter: owner._id, occurredOn: new Date(report.occurredOn), createdAt: new Date('2025-02-10') };
  const [first, second] = await Item.create([{ ...common, title: 'Search (blue) notebook' }, { ...common, title: 'Search second notebook', description: 'Left near the (blue) desk.' }]);
  await Item.create({ ...common, title: 'Search blue notebook' });
  await Item.create({ ...common, title: 'Search (blue) hidden notebook', visibility: 'hidden' });
  await Item.create({ ...common, title: 'Search (blue) withdrawn notebook', withdrawnAt: new Date() });
  await Item.create({ ...common, title: 'Search (blue) recovered notebook', kind: 'lost', status: 'recovered', recoveredAt: new Date() });
  const filter = new URLSearchParams({ q: '(blue)', kind: 'found', category: 'books', location: 'LIBRARY', from: report.occurredOn, to: report.occurredOn, status: 'open', limit: '1' });
  const a = await read(await api(`/items?${filter}`), 200);
  assert.deepEqual(a.meta, { page: 1, limit: 1, hasMore: true });
  assert.equal(a.data[0].id, second.id);
  const b = await read(await api(`/items?${filter}&page=2`), 200);
  assert.deepEqual(b.meta, { page: 2, limit: 1, hasMore: false });
  assert.equal(b.data[0].id, first.id);
  const recovered = await read(await api('/items?status=recovered&q=recovered%20notebook'), 200);
  assert.equal(recovered.data.length, 1);
});

test('allows only approved recovery transitions and blocks edits and withdrawal with a pending claim', async () => {
  const lost = await create();
  const found = await create({ kind: 'found' });
  const recover = (id) => api(`/items/${id}/recover`, { method: 'POST', cookie: ownerCookie });
  await read(await recover(found.id), 409);
  const recovered = await read(await recover(lost.id), 200);
  assert.equal(recovered.data.status, 'recovered');
  assert.equal((await read(await recover(lost.id), 200)).data.recoveredAt, recovered.data.recoveredAt);
  await read(await api(`/items/${lost.id}`, { method: 'DELETE', cookie: ownerCookie }), 409);
  const claim = await Claim.create({ item: found.id, claimant: other._id, evidence: 'Private fixture evidence for the item.' });
  await read(await api(`/items/${found.id}`, { method: 'PATCH', cookie: ownerCookie, body: { title: 'Blocked edit' } }), 409);
  await read(await api(`/items/${found.id}`, { method: 'DELETE', cookie: ownerCookie }), 409);
  await read(await upload(found.id), 409);
  await Item.updateOne({ _id: found.id }, { status: 'claim_accepted', acceptedClaim: claim.id });
  await read(await recover(found.id), 409);
  await Claim.updateOne({ _id: claim.id }, { status: 'accepted', reviewedBy: owner._id, reviewedAt: new Date() });
  assert.equal((await read(await recover(found.id), 200)).data.status, 'recovered');
});

test('validates signatures, declared media types, decoding, dimensions, part count and byte limits', async () => {
  const item = await create();
  await read(await upload(item.id, multipart(Buffer.from('<svg/>'), 'image/png', 'fake.png')), 415);
  await read(await upload(item.id, multipart(png, 'image/jpeg', 'misleading.jpg')), 415);
  await read(await upload(item.id, multipart(png.subarray(0, 20), 'image/png')), 400);
  const tooWide = await sharp({ create: { width: 4097, height: 2, channels: 3, background: 'white' } }).png().toBuffer();
  await read(await upload(item.id, multipart(tooWide, 'image/png')), 400);
  const frames = Buffer.from([255, 0, 0, 0, 0, 255]);
  const animated = await sharp(frames, { raw: { width: 1, height: 2, channels: 3, pageHeight: 1 } })
    .webp({ loop: 0, delay: [200, 200] }).toBuffer();
  assert.equal((await sharp(animated).metadata()).pages, 2);
  await read(await upload(item.id, multipart(animated, 'image/webp')), 400);
  await read(await upload(item.id, multipart(Buffer.alloc(MAX_IMAGE_BYTES + 1), 'image/png')), 413);
  const multi = multipart(png, 'image/png');
  multi.append('image', new Blob([png], { type: 'image/png' }), 'second.png');
  await read(await upload(item.id, multi), 400);
  assert.equal((await Item.findById(item.id)).image, undefined);
});

test('re-encodes a real upload, serves only authorized image URLs and keeps hidden reports private', async () => {
  const item = await create();
  await read(await upload(item.id, multipart(png, 'image/png'), otherCookie), 404);
  const uploaded = await read(await upload(item.id, multipart(png, 'image/png', '..\\dangerous.exe')), 200);
  assert.deepEqual(Object.keys(uploaded.data.image).sort(), ['alt', 'height', 'url', 'width']);
  const stored = await Item.findById(item.id).select('+image.key');
  assert.match(stored.image.key, /^[a-f\d-]+\.webp$/);
  const publicImage = await api(`/items/${item.id}/image`);
  assert.equal(publicImage.headers.get('content-type'), 'image/webp');
  assert.equal(publicImage.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(publicImage.headers.get('cache-control'), 'no-store');
  assert.equal((await sharp(Buffer.from(await publicImage.arrayBuffer())).metadata()).format, 'webp');
  await Item.updateOne({ _id: item.id }, { visibility: 'hidden' });
  await read(await api(`/items/${item.id}`), 404);
  await read(await api(`/items/${item.id}/image`), 404);
  await read(await api(`/me/items/${item.id}/image`, { cookie: otherCookie }), 404);
  await read(await api(`/me/items/${item.id}/image`), 401);
  assert.equal((await api(`/me/items/${item.id}/image`, { cookie: ownerCookie })).status, 200);
  await read(await upload(item.id), 409);
});

test('cleans replaced, deleted, withdrawn and unreferenced files without deleting an active image', async (t) => {
  const item = await create();
  await read(await upload(item.id), 200);
  const first = (await Item.findById(item.id).select('+image.key')).image.key;
  const originalCount = (await readdir(uploadDirectory)).length;
  const compareAndSet = t.mock.method(Item, 'findOneAndUpdate', () => ({ lean: async () => null }));
  try {
    await read(await upload(item.id), 409);
    assert.equal((await readdir(uploadDirectory)).length, originalCount);
  } finally {
    compareAndSet.mock.restore();
  }
  const lostAcknowledgement = t.mock.method(Item, 'findOneAndUpdate', () => ({ lean: async () => {
    const error = new Error('Fixture disconnect');
    error.name = 'MongoNetworkError';
    throw error;
  } }));
  let uncertain;
  try {
    const previousKeys = await readdir(uploadDirectory);
    await read(await upload(item.id), 503);
    const uncertainKeys = (await readdir(uploadDirectory)).filter((key) => !previousKeys.includes(key));
    assert.equal(uncertainKeys.length, 1);
    [uncertain] = uncertainKeys;
  } finally {
    lostAcknowledgement.mock.restore();
  }
  await read(await upload(item.id), 200);
  const current = (await Item.findById(item.id).select('+image.key')).image.key;
  assert.ok(!(await readdir(uploadDirectory)).includes(first));
  const orphan = `${randomUUID()}.webp`;
  await writeFile(join(uploadDirectory, orphan), png);
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  for (const key of [orphan, uncertain, current]) await utimes(join(uploadDirectory, key), old, old);
  assert.equal(await reconcileImages(uploadDirectory), 2);
  assert.ok((await readdir(uploadDirectory)).includes(current));
  assert.equal((await api(`/items/${item.id}/image`, { method: 'DELETE', cookie: ownerCookie })).status, 204);
  assert.ok(!(await readdir(uploadDirectory)).includes(current));
  await read(await upload(item.id), 200);
  const withdrawn = (await Item.findById(item.id).select('+image.key')).image.key;
  assert.equal((await api(`/items/${item.id}`, { method: 'DELETE', cookie: ownerCookie })).status, 204);
  assert.ok(!(await readdir(uploadDirectory)).includes(withdrawn));
  await read(await api(`/items/${item.id}/image`), 404);
  await read(await api(`/me/items/${item.id}/image`, { cookie: ownerCookie }), 404);
});

test('keeps reports and images available after a live MongoDB reconnect', async (t) => {
  const item = await create();
  await read(await upload(item.id), 200);
  const hello = await mongoose.connection.db.command({ hello: 1 });
  assert.equal(hello.isWritablePrimary, true);
  t.diagnostic(`MongoDB ${mongo.version}, replica set ${hello.setName}, writable primary`);
  await disconnectDatabase();
  await read(await api(`/items/${item.id}`), 503);
  await connectDatabase(mongo.uri);
  assert.equal((await read(await api(`/items/${item.id}`), 200)).data.id, item.id);
  assert.equal((await api(`/items/${item.id}/image`)).status, 200);
});
