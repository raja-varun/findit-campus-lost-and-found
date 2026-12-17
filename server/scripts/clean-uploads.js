import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { readConfig } from '../src/config/env.js';
import { DEFAULT_UPLOAD_DIRECTORY, reconcileImages } from '../src/items/images.js';

try {
  const { mongoUri, uploadDirectory = DEFAULT_UPLOAD_DIRECTORY } = readConfig();
  if (!mongoUri) throw new Error('MONGODB_URI is required.');
  await connectDatabase(mongoUri);
  const removed = await reconcileImages(uploadDirectory);
  console.info(`Removed ${removed} unreferenced image files.`);
} catch (error) {
  console.error(`Image cleanup failed (${error.name}). Check the database configuration and filesystem permissions.`);
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
