import { localReplicaSettings, startMongoReplica } from './mongo-replica.js';

try {
  const mongo = await startMongoReplica(await localReplicaSettings());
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
