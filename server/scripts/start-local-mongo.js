import { join } from 'node:path';
import { getLocalDirectory, startMongoReplica } from './mongo-replica.js';

try {
  const port = Number(process.env.MONGO_LOCAL_PORT ?? 27018);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('MONGO_LOCAL_PORT must be an integer from 1024 to 65535.');
  }
  const local = await getLocalDirectory();
  const dataFolder = port === 27018 ? 'mongodb' : `mongodb-${port}`;
  const mongo = await startMongoReplica({
    dbPath: join(local, dataFolder), port, name: 'findit-local', database: 'findit',
  });
  process.once('SIGINT', mongo.stop);
  process.once('SIGTERM', mongo.stop);
  console.info(`MongoDB ${mongo.version} is writable at ${mongo.uri}`);
  console.info('Keep this terminal open while developing. Press Ctrl+C to stop MongoDB.');
  const { code } = await mongo.exited;
  await mongo.stop();
  if (code) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
