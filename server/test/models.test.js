import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { Claim } from '../src/models/claim.js';
import { Item } from '../src/models/item.js';
import { User } from '../src/models/user.js';

const reporter = new mongoose.Types.ObjectId();
const validItem = {
  reporter,
  kind: 'found',
  title: 'Blue notebook',
  description: 'Found by the study desks.',
  category: 'books',
  location: 'Library',
  occurredOn: '2026-01-01',
};

test('users normalize emails and default to the regular role', async () => {
  const user = new User({ displayName: 'FindIt Student', email: ' Student@example.test ', passwordHash: 'test-hash' });
  await user.validate();
  assert.equal(user.email, 'student@example.test');
  assert.equal(user.role, 'user');
  assert.equal(User.schema.path('passwordHash').options.select, false);
});

test('item model validates date storage, media key and recovery state', async () => {
  const item = new Item(validItem);
  await item.validate();
  assert.equal(item.status, 'open');
  assert.equal(item.visibility, 'visible');

  const invalid = new Item({
    ...validItem,
    occurredOn: '2026-01-01T12:00:00Z',
    status: 'recovered',
    image: { key: '../image.webp', mimeType: 'image/webp', byteLength: 128, width: 16, height: 16 },
  });
  await assert.rejects(invalid.validate(), (error) => {
    assert.deepEqual(Object.keys(error.errors).sort(), ['acceptedClaim', 'image.key', 'occurredOn', 'recoveredAt']);
    return true;
  });
});

test('private claim evidence is excluded by default and decisions require a reviewer', async () => {
  const claim = new Claim({
    item: new mongoose.Types.ObjectId(),
    claimant: new mongoose.Types.ObjectId(),
    evidence: 'Initials written inside the back cover.',
  });
  await claim.validate();
  assert.equal(claim.status, 'pending');
  assert.equal(Claim.schema.path('evidence').options.select, false);

  claim.status = 'accepted';
  await assert.rejects(claim.validate(), (error) => {
    assert.deepEqual(Object.keys(error.errors).sort(), ['reviewedAt', 'reviewedBy']);
    return true;
  });

  claim.reviewedBy = reporter;
  claim.reviewedAt = new Date();
  await claim.validate();
});
