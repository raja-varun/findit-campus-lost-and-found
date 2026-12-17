import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase, isDatabaseReady } from './config/database.js';
import { readConfig } from './config/env.js';

async function start() {
  const { host, port, mongoUri } = readConfig();
  if (mongoUri) {
    try {
      await connectDatabase(mongoUri);
    } catch (error) {
      throw new Error(
        `MongoDB connection failed (${error.name}). Check MONGODB_URI and server availability.`,
        { cause: error },
      );
    }
  } else {
    console.info('MongoDB is unconfigured. API readiness will return 503.');
  }

  const server = createApp({ isDatabaseReady }).listen(port, host, () => {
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

start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
