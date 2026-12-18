import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import { getLocalDirectory, startMongoReplica } from '../scripts/mongo-replica.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import { connectDatabase, disconnectDatabase, initializeAuthIndexes, initializeItemIndexes, isDatabaseConnected } from '../src/config/database.js';
import { readConfig } from '../src/config/env.js';
import { localMongoUri } from '../src/config/local-demo.js';
import { Claim } from '../src/models/claim.js';
import { Item } from '../src/models/item.js';
import { ModerationAction } from '../src/models/moderation-action.js';
import { User } from '../src/models/user.js';

const origin = 'http://127.0.0.1:5173';
const evidence = 'A private fixture note about a distinctive mark.';
const reason = 'Fixture report requires a moderation review.';
const baseReport = { title: 'Teal insulated water bottle', description: 'A fixture bottle by the library window.', category: 'accessories', location: 'Main Library' };
const run = promisify(execFile);
let local, root, mongo, server, base, admin, owner, claimant, bystander;

function request(path, { method = 'GET', account, body, source = origin } = {}) {
  const form = body instanceof FormData;
  return fetch(base + path, { method, headers: {
    Origin: source, ...(account && { Cookie: account.cookie }), ...(body && !form && { 'Content-Type': 'application/json' }),
  }, body: form || body === undefined ? body : JSON.stringify(body) });
}

async function json(response, status) {
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return data;
}

const item = (fields = {}, account = owner) => Item.create({
  kind: 'found', reporter: account.id, occurredOn: new Date('2025-12-04'), ...baseReport, ...fields,
});
const moderate = (report, visibility, account = admin, description = reason) => request(`/admin/items/${report.id}/visibility`, {
  method: 'PATCH', account, body: { visibility, reason: description },
});
const history = async (report) => (await json(await request(`/admin/moderation/history?itemId=${report.id}`, { account: admin }), 200)).data;
const makeClaim = (report, account = claimant) => request(`/items/${report.id}/claims`, { method: 'POST', account, body: { evidence } });
const accept = (claim) => request(`/claims/${claim.id}/decision`, { method: 'PATCH', account: owner, body: { decision: 'accepted' } });
const recover = (report) => request(`/items/${report.id}/recover`, { method: 'POST', account: owner });

async function imageFixture() {
  const body = new FormData();
  const asset = await readFile(new URL('../demo-assets/bottle.webp', import.meta.url));
  body.set('image', new Blob([asset], { type: 'image/webp' }), 'fixture.webp');
  return body;
}

const uploadImage = (report, body) => request(`/items/${report.id}/image`, { method: 'PUT', account: owner, body });

before(async () => {
  local = await getLocalDirectory();
  root = await mkdtemp(join(local, 'moderation-test-'));
  mongo = await startMongoReplica({ dbPath: join(root, 'db'), name: 'findit-moderation', database: 'findit_moderation' });
  await connectDatabase(mongo.uri);
  await Promise.all([initializeAuthIndexes(), initializeItemIndexes()]);
  server = createApp({ isDatabaseConnected, uploadDirectory: join(root, 'uploads') }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const password = 'Moderation integration fixture only!';
  const passwordHash = await hashPassword(password);
  [admin, owner, claimant, bystander] = await Promise.all(['admin', 'owner', 'claimant', 'bystander'].map(async (displayName) => {
    const email = `${displayName}@moderation.example.test`;
    const user = await User.create({ displayName, email, passwordHash, role: 'user' });
    const login = await request('/auth/login', { method: 'POST', body: { email, password } });
    assert.equal(login.status, 200);
    return { id: user._id, email, cookie: login.headers.get('set-cookie').split(';')[0] };
  }));
  const script = fileURLToPath(new URL('../scripts/provision-admin.js', import.meta.url));
  const output = await run(process.execPath, [script, admin.email], {
    env: { ...process.env, NODE_ENV: 'development', APP_ORIGIN: origin, HOST: '127.0.0.1', MONGODB_URI: mongo.uri, FINDIT_DEMO: '0' },
  });
  assert.match(output.stdout, /promoted to administrator/);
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
      assert.match(basename(resolved), /^moderation-test-[A-Za-z\d]+$/);
      await rm(resolved, { recursive: true, force: true, maxRetries: 4 });
    }
  }
});

test('uses the provisioned role on an existing session and denies anonymous and regular moderation access', async () => {
  const report = await item();
  assert.equal((await json(await request('/auth/me', { account: admin }), 200)).data.role, 'admin');
  for (const path of ['/admin/items', '/admin/moderation/history', '/admin/moderation/stats', `/admin/items/${report.id}/image`]) {
    await json(await request(path), 401);
    await json(await request(path, { account: owner }), 403);
  }
  await json(await moderate(report, 'hidden', owner), 403);
  assert.equal((await Item.findById(report.id)).visibility, 'visible');
  assert.deepEqual(await history(report), []);
});

test('validates same-origin moderation mutations, allowlisted input, IDs and paging', async () => {
  const report = await item();
  const path = `/admin/items/${report.id}/visibility`;
  const patch = (body, source) => request(path, { method: 'PATCH', account: admin, body, source });
  for (const body of [{ visibility: 'visible', reason: 'bad' }, { visibility: 'withdrawn', reason }, { visibility: 'hidden', reason, actor: bystander.id }, { visibility: 'hidden', reason: 'x'.repeat(301) }]) {
    await json(await patch(body), 400);
  }
  await json(await patch({ visibility: 'hidden', reason }, 'https://outside.example.test'), 403);
  await json(await request('/admin/items/invalid/visibility', { method: 'PATCH', account: admin, body: { visibility: 'hidden', reason } }), 400);
  const missing = { id: new mongoose.Types.ObjectId() };
  await json(await moderate(missing, 'hidden'), 404);
  for (const query of ['q=teal&q=bottle', 'visibility=other', 'limit=51', 'reporter=arbitrary']) {
    await json(await request(`/admin/items?${query}`, { account: admin }), 400);
  }
  await json(await request('/admin/moderation/history?itemId=invalid', { account: admin }), 400);
});

test('hides and restores with search filters, statistics, newest-first history and safe retries', async () => {
  const report = await item({ title: 'Unique fixture telescope', category: 'electronics' });
  const before = (await json(await request('/admin/moderation/stats', { account: admin }), 200)).data;
  const [first, second] = await Promise.all([moderate(report, 'hidden'), moderate(report, 'hidden')]);
  const hidden = (await json(first, 200)).data;
  assert.equal((await json(second, 200)).data.moderation.changedAt, hidden.moderation.changedAt);
  assert.equal(hidden.moderation.actorId, admin.id.toString());
  assert.equal(hidden.moderation.action, 'hide');
  const found = await json(await request('/admin/items?q=fixture+telescope&visibility=hidden&category=electronics&status=open', { account: admin }), 200);
  assert.deepEqual(found.data.map(({ id }) => id), [report.id]);
  assert.equal((await history(report)).length, 1);
  const afterHide = (await json(await request('/admin/moderation/stats', { account: admin }), 200)).data;
  assert.equal(afterHide.reports.hidden, before.reports.hidden + 1);
  assert.equal(afterHide.reports.visible, before.reports.visible - 1);
  assert.equal(afterHide.actions.hide, before.actions.hide + 1);

  const restored = (await json(await moderate(report, 'visible', admin, 'Fixture review resolved.'), 200)).data;
  assert.equal(restored.visibility, 'visible');
  assert.equal(restored.moderation.action, 'restore');
  const entries = await history(report);
  assert.deepEqual(entries.map(({ action }) => action), ['restore', 'hide']);
  assert.equal(entries[0].reason, 'Fixture review resolved.');
  assert.ok(entries.every((entry) => entry.itemId === report.id && entry.actorId === admin.id.toString() && !Number.isNaN(Date.parse(entry.createdAt))));
  const page = await json(await request(`/admin/moderation/history?itemId=${report.id}&limit=1&page=2`, { account: admin }), 200);
  assert.equal(page.data[0].action, 'hide');
  assert.equal(page.meta.hasMore, false);
});

test('hiding removes reports, photos and matches publicly while retaining the owner and admin image routes', async () => {
  const report = await item();
  const lost = await item({ kind: 'lost', occurredOn: new Date('2025-12-02') }, claimant);
  await json(await uploadImage(report, await imageFixture()), 200);
  const matchPath = `/items/${lost.id}/matches`;
  assert.ok((await json(await request(matchPath, { account: claimant }), 200)).data.some(({ item }) => item.id === report.id));
  assert.equal((await request(`/items/${report.id}/image`)).status, 200);
  await json(await moderate(report, 'hidden'), 200);
  assert.equal((await request(`/items/${report.id}`)).status, 404);
  assert.equal((await request(`/items/${report.id}/image`)).status, 404);
  assert.ok(!(await json(await request('/items?q=insulated'), 200)).data.some(({ id }) => id === report.id));
  assert.ok(!(await json(await request(matchPath, { account: claimant }), 200)).data.some(({ item }) => item.id === report.id));
  assert.equal((await request(`/me/items/${report.id}/image`, { account: claimant })).status, 404);
  assert.equal((await request(`/me/items/${report.id}/image`, { account: owner })).status, 200);
  const image = await request(`/admin/items/${report.id}/image`, { account: admin });
  assert.equal(image.status, 200);
  assert.equal(image.headers.get('content-type'), 'image/webp');
  assert.equal(image.headers.get('cache-control'), 'no-store');
  await json(await moderate(report, 'visible'), 200);
  assert.equal((await request(`/items/${report.id}/image`)).status, 200);
  assert.ok((await json(await request(matchPath, { account: claimant }), 200)).data.some(({ item }) => item.id === report.id));
});

test('pauses claims and recovery while hidden and keeps evidence private from admin', async () => {
  const report = await item();
  const claim = (await json(await makeClaim(report), 201)).data;
  await json(await moderate(report, 'hidden'), 200);
  await json(await makeClaim(report, bystander), 404);
  await json(await accept(claim), 409);
  assert.equal((await Claim.findById(claim.id)).status, 'pending');
  await json(await request(`/claims/${claim.id}`, { account: admin }), 404);
  assert.equal((await json(await request(`/claims/${claim.id}`, { account: claimant }), 200)).data.evidence, evidence);
  const dashboard = await json(await request('/admin/items?visibility=hidden', { account: admin }), 200);
  assert.ok(dashboard.data.some(({ id }) => id === report.id));
  assert.doesNotMatch(JSON.stringify({ dashboard, entries: await history(report) }), /private fixture note|claimantDisplayName|reviewNote|acceptedClaim/);

  await json(await moderate(report, 'visible'), 200);
  await json(await accept(claim), 200);
  await json(await moderate(report, 'hidden'), 200);
  await json(await recover(report), 409);
  await json(await moderate(report, 'visible'), 200);
  assert.equal((await json(await recover(report), 200)).data.status, 'recovered');
  assert.equal((await Claim.findById(claim.id)).status, 'accepted');
});

test('concurrent acceptance and hide preserve the report and claim states', async () => {
  const report = await item();
  const claim = (await json(await makeClaim(report), 201)).data;
  const [hidden, acceptance] = await Promise.all([moderate(report, 'hidden'), accept(claim)]);
  await json(hidden, 200);
  assert.ok([200, 409].includes(acceptance.status));
  const stored = await Item.findById(report.id);
  const decision = await Claim.findById(claim.id);
  assert.equal(stored.visibility, 'hidden');
  assert.deepEqual([stored.status, decision.status], acceptance.status === 200 ? ['claim_accepted', 'accepted'] : ['open', 'pending']);
  assert.equal((await history(report)).length, 1);
});

test('serializes claim submission with hide and preserves claims committed first', async () => {
  const report = await item();
  const [submission, hide] = await Promise.all([makeClaim(report), moderate(report, 'hidden')]);
  await json(hide, 200);
  assert.ok([201, 404].includes(submission.status));
  const saved = await Claim.find({ item: report.id }).lean();
  if (submission.status === 201) {
    const { data } = await json(submission, 201);
    assert.deepEqual(saved.map((claim) => [claim._id.toString(), claim.status]), [[data.id, 'pending']]);
    const { data: privateClaim } = await json(await request(`/claims/${data.id}`, { account: claimant }), 200);
    assert.equal(privateClaim.evidence, evidence);
    assert.equal(privateClaim.report, null);
  } else {
    await json(submission, 404);
    assert.deepEqual(saved, []);
  }
  await json(await request(`/items/${report.id}`), 404);
  await json(await makeClaim(report, bystander), 404);
  assert.deepEqual((await history(report)).map(({ action }) => action), ['hide']);
});

test('serializes image upload with hide and keeps hidden image access scoped', async () => {
  const report = await item();
  const uploads = join(root, 'uploads');
  await mkdir(uploads, { recursive: true });
  const originalKeys = await readdir(uploads);
  const body = await imageFixture();
  const [upload, hide] = await Promise.all([uploadImage(report, body), moderate(report, 'hidden')]);
  await json(hide, 200);
  assert.ok([200, 409].includes(upload.status));
  await json(upload, upload.status);
  const stored = await Item.findById(report.id);
  assert.equal(stored.visibility, 'hidden');
  assert.equal(Boolean(stored.image), upload.status === 200);
  assert.deepEqual((await readdir(uploads)).filter((key) => !originalKeys.includes(key)), stored.image ? [stored.image.key] : []);
  assert.equal((await request(`/items/${report.id}/image`)).status, 404);
  assert.equal((await request(`/me/items/${report.id}/image`, { account: bystander })).status, 404);
  const ownerImage = await request(`/me/items/${report.id}/image`, { account: owner });
  assert.equal(ownerImage.status, stored.image ? 200 : 404);
  await ownerImage.arrayBuffer();
  assert.deepEqual((await history(report)).map(({ action }) => action), ['hide']);
});

test('rolls back visibility if MongoDB refuses the audit record', async () => {
  const report = await item();
  const database = mongoose.connection.db;
  await database.command({ collMod: ModerationAction.collection.name, validator: { reason: { $ne: reason } } });
  try {
    await json(await moderate(report, 'hidden'), 500);
    const afterFailure = await Item.findById(report.id).select('+claimRevision +moderation');
    assert.equal(afterFailure.visibility, 'visible');
    assert.equal(afterFailure.claimRevision, 0);
    assert.equal(afterFailure.moderation, undefined);
    assert.deepEqual(await history(report), []);
  } finally {
    await database.command({ collMod: ModerationAction.collection.name, validator: {} });
  }
});

test('rejects withdrawn and inconsistent restores and keeps demo routing isolated from normal and production settings', async () => {
  const withdrawn = await item({ visibility: 'hidden', withdrawnAt: new Date() });
  await json(await moderate(withdrawn, 'visible'), 409);
  const invalid = await item({ visibility: 'hidden' });
  await Item.updateOne({ _id: invalid.id }, { status: 'claim_accepted' });
  await json(await moderate(invalid, 'visible'), 409);
  assert.deepEqual(await history(invalid), []);

  const env = { MONGODB_URI: mongo.uri, FINDIT_DEMO: '1' };
  assert.equal(new URL(readConfig(env).mongoUri).pathname, '/findit_demo');
  assert.match(readConfig(env).uploadDirectory, /[\\/]\.local[\\/]demo[\\/]uploads$/);
  assert.equal(readConfig({ MONGODB_URI: mongo.uri }).mongoUri, mongo.uri);
  assert.throws(() => localMongoUri('mongodb://remote.example.test/findit', {}), /loopback/);
  assert.throws(() => localMongoUri(mongo.uri, { NODE_ENV: 'production' }), /non-production/);
});
