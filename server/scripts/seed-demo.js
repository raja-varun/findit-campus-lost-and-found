import { randomBytes } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { hashPassword } from '../src/auth/passwords.js';
import { connectDatabase, disconnectDatabase, initializeAuthIndexes, initializeItemIndexes } from '../src/config/database.js';
import { readConfig } from '../src/config/env.js';
import { demoDirectory, demoUploads, localMongoUri } from '../src/config/local-demo.js';
import { transaction } from '../src/config/transactions.js';
import { imageStorage, normalizeImage } from '../src/items/images.js';
import { Claim } from '../src/models/claim.js';
import { Item } from '../src/models/item.js';
import { ModerationAction } from '../src/models/moderation-action.js';
import { Session } from '../src/models/session.js';
import { User } from '../src/models/user.js';
import { demoClaims, demoPeople, demoReports } from './demo-fixtures.js';

try {
  const { mongoUri } = readConfig();
  await connectDatabase(localMongoUri(mongoUri, process.env, 'findit_demo'));
  const records = await Promise.all([User, Item, Claim, Session, ModerationAction].map((model) => model.exists({})));
  if (records.some(Boolean)) throw new Error('The isolated findit_demo database already contains data. Existing records were preserved.');
  await Promise.all([initializeAuthIndexes(), initializeItemIndexes()]);

  const id = () => new mongoose.Types.ObjectId();
  const credentials = demoPeople.map(({ email, role }) => ({ email, role, password: randomBytes(18).toString('base64url') }));
  const accounts = new Map(await Promise.all(demoPeople.map(async ({ key, ...account }, index) => [key, {
    ...account, _id: id(), passwordHash: await hashPassword(credentials[index].password),
  }])));
  const changedAt = new Date();
  const hiddenReason = 'Fictional demo duplicate of the notebook report.';
  const actor = accounts.get('admin')._id;
  const reports = new Map();
  const storage = imageStorage(demoUploads);
  const files = [];
  for (const { key, reporter, asset, ...report } of demoReports()) {
    let image;
    if (asset) {
      const buffer = await readFile(new URL(`../demo-assets/${asset}`, import.meta.url));
      const file = await normalizeImage({ buffer, mimetype: 'image/webp' });
      files.push(file);
      image = file.metadata;
    }
    reports.set(key, { _id: id(), ...report, reporter: accounts.get(reporter)._id, ...(image && { image }),
      ...(report.visibility === 'hidden' && { moderation: { actor, reason: hiddenReason, changedAt } }) });
  }

  const claims = demoClaims.map(({ item, claimant, ...claim }) => {
    const report = reports.get(item);
    const _id = id();
    if (claim.status === 'accepted') Object.assign(report, { acceptedClaim: _id, status: 'claim_accepted' });
    return { ...claim, _id, item: report._id, claimant: accounts.get(claimant)._id,
      ...(claim.status !== 'pending' && { reviewedAt: changedAt, reviewedBy: report.reporter }) };
  });

  await mkdir(demoDirectory, { recursive: true });
  const credentialPath = join(demoDirectory, 'credentials.json');
  await writeFile(credentialPath, `${JSON.stringify(credentials, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  const storedKeys = [];
  try {
    for (const file of files) {
      await storage.write(file);
      storedKeys.push(file.metadata.key);
    }
  } catch (error) {
    await Promise.allSettled([...storedKeys.map(storage.remove), unlink(credentialPath)]);
    throw error;
  }
  await transaction(async (session) => {
    await User.insertMany([...accounts.values()], { session });
    await Item.insertMany([...reports.values()], { session });
    await Claim.insertMany(claims, { session });
    await ModerationAction.create([{ actor, report: reports.get('hidden')._id, action: 'hide', reason: hiddenReason, createdAt: changedAt }], { session });
  });
  console.info(`Seeded ${accounts.size} fictional accounts, ${reports.size} reports and ${claims.length} claims in findit_demo.`);
  console.info(`Generated sign-in details are in the ignored file ${credentialPath}.`);
} catch (error) {
  console.error(error.name === 'Error' && !error.code ? error.message : `Demo seeding failed (${error.code || error.name}). Existing database records were preserved.`);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
