import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { readConfig } from '../src/config/env.js';
import { localMongoUri } from '../src/config/local-demo.js';
import { isValidEmail, User } from '../src/models/user.js';

try {
  const email = process.argv[2]?.trim().toLowerCase();
  if (process.argv.length !== 3 || !email || !isValidEmail(email)) {
    throw new Error('Pass the email of one existing local account.');
  }
  const { mongoUri } = readConfig();
  await connectDatabase(localMongoUri(mongoUri, process.env));
  const result = await User.updateOne({ email }, { $set: { role: 'admin' } }, { runValidators: true });
  if (!result.matchedCount) throw new Error('Register the account in FindIt before provisioning it.');
  console.info(result.modifiedCount ? 'Existing local account promoted to administrator.' : 'The account already has administrator access.');
} catch (error) {
  console.error(error.name === 'Error' ? error.message : `Provisioning failed (${error.name}).`);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
