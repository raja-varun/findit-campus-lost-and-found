import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { getLocalDirectory, startMongoReplica } from '../scripts/mongo-replica.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import { connectDatabase, disconnectDatabase, initializeAuthIndexes, initializeItemIndexes, isDatabaseConnected } from '../src/config/database.js';
import { Claim } from '../src/models/claim.js';
import { Item } from '../src/models/item.js';
import { User } from '../src/models/user.js';

const origin = 'http://127.0.0.1:5173';
const evidence = 'The fixture has an etched triangle under the cap.';
const defaults = { kind: 'found', title: 'Blue bottle', description: 'A bottle reported near the library.', category: 'accessories', location: 'Main Library', occurredOn: new Date('2025-11-14') };
let local, root, mongo, server, base, reporter, student, rival, admin;

function api(path, { method = 'GET', account, body, requestOrigin = origin } = {}) {
  return fetch(base + path, { method, headers: {
    Origin: requestOrigin, ...(account && { Cookie: account.cookie }), ...(body !== undefined && { 'Content-Type': 'application/json' }),
  }, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function expectJson(response, status) {
  const payload = await response.json();
  assert.equal(response.status, status, JSON.stringify(payload));
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return payload;
}

const item = (fields = {}, account = reporter) => Item.create({ ...defaults, reporter: account.id, ...fields });
const submit = (report, account = student, body = { evidence }) => api(`/items/${report.id}/claims`, { method: 'POST', account, body });
const decide = (claim, decision, account = reporter, note) => api(`/claims/${claim.id}/decision`, {
  method: 'PATCH', account, body: { decision, ...(note !== undefined && { reviewNote: note }) },
});
const addClaim = async (report, account) => (await expectJson(await submit(report, account), 201)).data;
const matches = async (report, account = student) => (await expectJson(await api(`/items/${report.id}/matches`, { account }), 200)).data;

before(async () => {
  local = await getLocalDirectory();
  root = await mkdtemp(join(local, 'claims-test-'));
  mongo = await startMongoReplica({ dbPath: join(root, 'db'), name: 'findit-claims', database: 'findit_claims' });
  await connectDatabase(mongo.uri);
  await Promise.all([initializeAuthIndexes(), initializeItemIndexes()]);
  server = createApp({ isDatabaseConnected, uploadDirectory: join(root, 'uploads') }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const password = 'Fixture account passphrase!';
  const passwordHash = await hashPassword(password);
  [reporter, student, rival, admin] = await Promise.all(['reporter', 'student', 'rival', 'admin'].map(async (displayName) => {
    const email = `${displayName}@claims.example.test`;
    const user = await User.create({ displayName, email, passwordHash, role: displayName === 'admin' ? 'admin' : 'user' });
    const login = await api('/auth/login', { method: 'POST', body: { email, password } });
    assert.equal(login.status, 200);
    return { id: user._id, cookie: login.headers.get('set-cookie').split(';')[0] };
  }));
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
      assert.match(basename(resolved), /^claims-test-[A-Za-z\d]+$/);
      await rm(resolved, { recursive: true, force: true, maxRetries: 4 });
    }
  }
});

test('scores normalized title overlap, location and date for both lookup directions', async () => {
  const lost = await item({ kind: 'lost', title: 'The ＢＬＵＥ water bottle bottle', location: 'Main—Library', occurredOn: new Date('2025-11-10') }, student);
  const found = await item();
  const [forward] = await matches(lost);
  const [reverse] = await matches(found, reporter);
  assert.deepEqual({ id: forward.item.id, score: forward.score, signals: forward.signals }, { id: found.id, score: 90, signals: ['category', 'title', 'location', 'date'] });
  assert.equal(reverse.item.id, lost.id);
  assert.equal(reverse.score, 90);
  assert.equal('reporter' in forward.item, false);
  assert.equal('evidence' in reverse.item, false);
});

test('uses the 65-point threshold and the inclusive seven- and thirty-day boundaries', async () => {
  const day = (number) => new Date(`2025-09-${String(number).padStart(2, '0')}`);
  const lost = await item({ kind: 'lost', category: 'books', title: 'Blue water bottle', occurredOn: day(1) }, student);
  const near = await item({ category: 'books', title: 'Blue bottle', location: 'Gym', occurredOn: day(8) });
  const threshold = await item({ category: 'books', title: 'Blue fluted green metal', occurredOn: day(9) });
  const far = await item({ category: 'books', title: 'Blue bottle', occurredOn: new Date('2025-10-01') });
  await item({ category: 'books', title: 'Blue bottle', location: 'Gym', occurredOn: day(9) });
  await item({ category: 'books', title: 'Blue fluted green metal plastic', occurredOn: day(9) });
  await item({ category: 'books', title: 'Unrelated notebook', location: 'Gym', occurredOn: day(2) });
  await item({ category: 'books', title: 'Blue bottle', occurredOn: new Date('2025-10-02') });
  await item({ category: 'books', title: 'Blue bottle', occurredOn: new Date('2025-08-31') });
  assert.deepEqual((await matches(lost)).map(({ item: report, score, signals }) => [report.id, score, signals]), [
    [far.id, 80, ['category', 'title', 'location']], [near.id, 70, ['category', 'title', 'date']], [threshold.id, 65, ['category', 'title', 'location']],
  ]);
});

test('ranks by score, gap and ID, caps results, and excludes ineligible reports', async () => {
  const common = { title: 'Brass keys', category: 'keys', occurredOn: new Date('2025-10-02') };
  const lost = await item({ ...common, kind: 'lost' }, student);
  const exact = await item(common);
  const tied = [];
  for (let index = 0; index < 12; index++) tied.push(await item({ ...common, occurredOn: new Date('2025-10-03') }));
  await item({ ...common, visibility: 'hidden' });
  await item({ ...common, withdrawnAt: new Date() });
  await item({ ...common, status: 'recovered', recoveredAt: new Date(), acceptedClaim: new mongoose.Types.ObjectId() });
  await item({ ...common, status: 'claim_accepted', acceptedClaim: new mongoose.Types.ObjectId() });
  await item({ ...common, kind: 'lost' });
  await item({ ...common, category: 'books' });
  await item(common, student);
  const expected = [exact.id, ...tied.map(({ id }) => id).sort().slice(0, 9)];
  assert.deepEqual((await matches(lost)).map(({ item: report }) => report.id), expected);
  assert.deepEqual((await matches(lost)).map(({ item: report }) => report.id), expected);
  await expectJson(await api(`/items/${lost.id}/matches`), 401);
  await expectJson(await api(`/items/${lost.id}/matches`, { account: reporter }), 404);
  await Item.updateOne({ _id: lost.id }, { visibility: 'hidden' });
  await expectJson(await api(`/items/${lost.id}/matches`, { account: student }), 409);
});

test('creates a private pending claim and scopes submitted, received and public data', async () => {
  const report = await item();
  const claim = await addClaim(report);
  assert.equal(claim.evidence, evidence);
  assert.equal(claim.status, 'pending');
  assert.equal(claim.reviewedAt, null);
  assert.equal(claim.canDecide, false);
  assert.equal((await Claim.findById(claim.id)).evidence, undefined);
  for (const account of [student, reporter]) {
    assert.equal((await expectJson(await api(`/claims/${claim.id}`, { account }), 200)).data.evidence, evidence);
  }
  for (const account of [rival, admin]) await expectJson(await api(`/claims/${claim.id}`, { account }), 404);
  await expectJson(await api(`/claims/${claim.id}`), 401);
  const received = await expectJson(await api('/me/received-claims?limit=1', { account: reporter }), 200);
  assert.equal(received.data[0].id, claim.id);
  assert.equal(received.data[0].canDecide, true);
  const scoped = await expectJson(await api(`/items/${report.id}/claims`, { account: reporter }), 200);
  assert.equal(scoped.data[0].id, claim.id);
  const ownedReport = await expectJson(await api(`/me/items/${report.id}`, { account: reporter }), 200);
  assert.equal(ownedReport.data.hasPendingClaims, true);
  await expectJson(await api(`/items/${report.id}/claims`, { account: admin }), 404);
  assert.deepEqual((await expectJson(await api('/me/received-claims', { account: admin }), 200)).data, []);
  assert.equal((await expectJson(await api('/me/claims', { account: student }), 200)).data[0].id, claim.id);
  const publicReport = await expectJson(await api(`/items/${report.id}`), 200);
  assert.doesNotMatch(JSON.stringify(publicReport), /etched triangle|claimantDisplayName|acceptedClaim/);
  await Item.updateOne({ _id: report.id }, { visibility: 'hidden', title: 'Private edited title' });
  assert.equal((await expectJson(await api(`/claims/${claim.id}`, { account: student }), 200)).data.report, null);
  assert.equal((await expectJson(await api(`/claims/${claim.id}`, { account: reporter }), 200)).data.evidence, evidence);
  await expectJson(await decide(claim, 'accepted'), 409);
});

test('rejects invalid input, anonymous and self claims, and duplicates including concurrent submissions', async () => {
  const report = await item();
  await expectJson(await api(`/items/${report.id}/claims`, { method: 'POST', body: { evidence } }), 401);
  await expectJson(await submit(report, reporter), 403);
  for (const body of [{ evidence: 'Too short' }, { evidence: 'x'.repeat(1501) }, { evidence, claimant: admin.id }, { evidence, role: 'admin' }]) {
    await expectJson(await submit(report, student, body), 400);
  }
  await expectJson(await submit(await item({ kind: 'lost' })), 409);
  await expectJson(await submit(await item({ visibility: 'hidden' })), 404);
  await expectJson(await submit(await item({ withdrawnAt: new Date() })), 404);
  await expectJson(await api('/claims/invalid', { account: student }), 400);
  const responses = await Promise.all([submit(report), submit(report)]);
  assert.deepEqual(responses.map(({ status }) => status).sort(), [201, 409]);
  await expectJson(await submit(report), 409);
  assert.equal(await Claim.countDocuments({ item: report.id }), 1);
});

test('permits only reporter decisions, preserves review fields on retries and allows a later claim after rejection', async () => {
  const report = await item();
  const claim = await addClaim(report);
  for (const account of [student, rival, admin]) await expectJson(await decide(claim, 'rejected', account), 404);
  await expectJson(await decide(claim, 'withdrawn'), 400);
  await expectJson(await decide(claim, 'rejected', reporter, 'x'.repeat(301)), 400);
  const { data: rejected } = await expectJson(await decide(claim, 'rejected', reporter, 'Mark does not match.'), 200);
  const { data: retry } = await expectJson(await decide(claim, 'rejected', reporter, 'Replacement note'), 200);
  assert.equal(retry.reviewedAt, rejected.reviewedAt);
  assert.equal(retry.reviewNote, 'Mark does not match.');
  await expectJson(await decide(claim, 'accepted'), 409);
  assert.equal((await addClaim(report)).status, 'pending');
  assert.equal((await Item.findById(report.id)).status, 'open');
});

test('actual concurrent HTTP acceptance of competing claims produces one winner and consistent recovery', async (t) => {
  const report = await item();
  const first = await addClaim(report, student);
  const second = await addClaim(report, rival);
  const replies = await Promise.all([decide(first, 'accepted'), decide(second, 'accepted')]);
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
  const winner = (await expectJson(replies.find(({ status }) => status === 200), 200)).data;
  const stored = await Claim.find({ item: report.id }).lean();
  assert.deepEqual(stored.map(({ status }) => status).sort(), ['accepted', 'rejected']);
  assert.ok(stored.every(({ reviewedAt, reviewedBy }) => reviewedAt instanceof Date && reviewedBy.equals(reporter.id)));
  const accepted = await Item.findById(report.id);
  assert.equal(accepted.status, 'claim_accepted');
  assert.equal(accepted.acceptedClaim.toString(), winner.id);
  const recover = (account) => api(`/items/${report.id}/recover`, { method: 'POST', account });
  await expectJson(await recover(student), 404);
  await expectJson(await api(`/items/${report.id}`, { method: 'DELETE', account: reporter }), 409);
  const recovered = (await expectJson(await recover(reporter), 200)).data;
  assert.equal(recovered.status, 'recovered');
  assert.equal((await expectJson(await recover(reporter), 200)).data.recoveredAt, recovered.recoveredAt);
  assert.equal((await expectJson(await decide(winner, 'accepted'), 200)).data.reviewedAt, winner.reviewedAt);
  await expectJson(await submit(report, admin), 409);
  t.diagnostic('Competing acceptance requests returned 200 and 409. Stored one accepted and one rejected claim.');
});

test('rolls back a real database failure during automatic rejection', async () => {
  const report = await item();
  const first = await addClaim(report);
  const second = await addClaim(report, rival);
  const initial = await Item.findById(report.id).select('+claimRevision');
  const database = mongoose.connection.db;
  const otherId = new mongoose.Types.ObjectId(second.id);
  await database.command({ collMod: Claim.collection.name, validator: { $or: [{ _id: { $ne: otherId } }, { status: { $ne: 'rejected' } }] } });
  try {
    await expectJson(await decide(first, 'accepted'), 500);
    const afterFailure = await Item.findById(report.id).select('+claimRevision');
    assert.equal(afterFailure.status, 'open');
    assert.equal(afterFailure.acceptedClaim, undefined);
    assert.equal(afterFailure.claimRevision, initial.claimRevision);
    assert.deepEqual((await Claim.find({ item: report.id })).map(({ status }) => status), ['pending', 'pending']);
  } finally {
    await database.command({ collMod: Claim.collection.name, validator: {} });
  }
  await expectJson(await decide(first, 'accepted'), 200);
});

test('returns a conflict and rolls back when the accepted-claim index rejects a decision', async () => {
  const report = await item();
  const pending = await addClaim(report);
  // Simulate an inconsistent record from outside the API that still satisfies the unique index.
  const accepted = await Claim.create({ item: report.id, claimant: rival.id, evidence, status: 'accepted',
    reviewedBy: reporter.id, reviewedAt: new Date() });
  const initial = await Item.findById(report.id).select('+claimRevision');

  const response = await decide(pending, 'accepted', reporter, 'Private fixture review note.');
  const stored = await Item.findById(report.id).select('+claimRevision');
  assert.equal(stored.status, 'open');
  assert.equal(stored.acceptedClaim, undefined);
  assert.equal(stored.claimRevision, initial.claimRevision);
  assert.equal((await Claim.findById(pending.id)).status, 'pending');
  assert.equal((await Claim.findById(accepted.id)).status, 'accepted');
  assert.deepEqual((await expectJson(response, 409)).error, {
    code: 'CONFLICT', message: 'This report already has an accepted claim.',
  });
});

test('serializes report withdrawal with claim submission and preserves independent lost recovery', async () => {
  const report = await item();
  const [submission, withdrawal] = await Promise.all([submit(report), api(`/items/${report.id}`, { method: 'DELETE', account: reporter })]);
  const saved = await Item.findById(report.id);
  if (submission.status === 201) {
    assert.equal(withdrawal.status, 409);
    assert.equal(saved.withdrawnAt, null);
    await expectJson(await api(`/items/${report.id}/recover`, { method: 'POST', account: reporter }), 409);
  } else {
    assert.equal(submission.status, 404);
    assert.equal(withdrawal.status, 204);
    assert.ok(saved.withdrawnAt);
    assert.equal(await Claim.countDocuments({ item: report.id }), 0);
  }
  const lost = await item({ kind: 'lost' }, student);
  const recovered = await expectJson(await api(`/items/${lost.id}/recover`, { method: 'POST', account: student }), 200);
  assert.equal(recovered.data.status, 'recovered');
});

test('a recovery request racing acceptance only succeeds after the claim becomes accepted', async () => {
  const report = await item();
  const claim = await addClaim(report);
  const recover = () => api(`/items/${report.id}/recover`, { method: 'POST', account: reporter });
  const [accepted, attemptedRecovery] = await Promise.all([decide(claim, 'accepted'), recover()]);
  await expectJson(accepted, 200);
  assert.ok([200, 409].includes(attemptedRecovery.status));
  const itemAfterRace = await Item.findById(report.id);
  assert.equal(itemAfterRace.acceptedClaim.toString(), claim.id);
  assert.equal(itemAfterRace.status, attemptedRecovery.status === 200 ? 'recovered' : 'claim_accepted');
  assert.equal((await Claim.findById(claim.id)).status, 'accepted');
  assert.equal((await expectJson(await recover(), 200)).data.status, 'recovered');
});

test('preserves accepted evidence and report status across a live database reconnect', async (t) => {
  const report = await item();
  const claim = await addClaim(report);
  await expectJson(await decide(claim, 'accepted'), 200);
  const primary = await mongoose.connection.db.command({ hello: 1 });
  assert.equal(primary.isWritablePrimary, true);
  t.diagnostic(`MongoDB ${mongo.version} on replica set ${primary.setName}`);
  await disconnectDatabase();
  await expectJson(await api(`/claims/${claim.id}`, { account: student }), 503);
  await connectDatabase(mongo.uri);
  const { data } = await expectJson(await api(`/claims/${claim.id}`, { account: student }), 200);
  assert.equal(data.evidence, evidence);
  assert.equal(data.status, 'accepted');
  assert.equal(data.report.status, 'claim_accepted');
});
