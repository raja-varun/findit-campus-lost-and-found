import { createApp } from './app.js';
import {
  connectDatabase, disconnectDatabase, initializeAuthIndexes, initializeItemIndexes, isDatabaseConnected, isDatabaseReady,
} from './config/database.js';
import { readConfig } from './config/env.js';

async function start() {
  const { host, port, mongoUri, trustedOrigin, secureCookies, uploadDirectory } = readConfig();
  if (mongoUri) {
    try {
      await connectDatabase(mongoUri);
    } catch (error) {
      throw new Error(
        `MongoDB connection failed (${error.name}). Check MONGODB_URI and server availability.`,
        { cause: error },
      );
    }
    try {
      await Promise.all([initializeAuthIndexes(), initializeItemIndexes()]);
    } catch (error) {
      throw new Error(`Could not prepare application indexes (${error.name}).`, { cause: error });
    }
  } else {
    console.info('MongoDB is unconfigured. API readiness will return 503.');
  }

  const app = createApp({ isDatabaseConnected, isDatabaseReady, trustedOrigin, secureCookies, uploadDirectory });
  const server = app.listen(port, host, () => {
    console.info(`FindIt API listening at http://${host}:${port}`);
  });

  server.on('error', async (error) => {
    console.error(`Could not start the API (${error.code || error.name}).`);
    process.exitCode = 1;
    await disconnectDatabase();
  });

  function stop() {
    server.close(async () => {
      await disconnectDatabase();
    });
  }

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

start().catch(async (error) => {
  console.error(error.message);
  process.exitCode = 1;
  await disconnectDatabase();
});
