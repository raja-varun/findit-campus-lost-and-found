import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { constants } from 'node:fs';
import { access, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createServer as createViteServer } from 'vite';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase, initializeAuthIndexes, initializeItemIndexes, isDatabaseConnected, isDatabaseReady } from '../src/config/database.js';
import { readConfig } from '../src/config/env.js';
import { demoDirectory, localMongoUri } from '../src/config/local-demo.js';
import { User } from '../src/models/user.js';
import { demoPeople } from './demo-fixtures.js';
import { localReplicaSettings, startOrReuseLocalMongo } from './mongo-replica.js';

const run = promisify(execFile);

async function initializeEnvironment(root) {
  for (const workspace of ['server', 'client']) {
    const path = join(root, workspace, '.env');
    try {
      await copyFile(`${path}.example`, path, constants.COPYFILE_EXCL);
      console.info(`Created ${workspace}/.env from its example.`);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  process.loadEnvFile(join(root, 'server', '.env'));
}

async function ensureDemo(root) {
  const moderator = demoPeople.find(({ role }) => role === 'admin');
  if (!await User.exists({ email: moderator.email, role: 'admin' })) {
    console.info('Initializing the isolated demo database.');
    try {
      await run(process.execPath, [join(root, 'server', 'scripts', 'seed-demo.js')], { windowsHide: true, cwd: root });
    } catch (error) {
      throw new Error('Demo setup failed. Run npm run demo:seed with the local MongoDB replica set running to see the setup error.', { cause: error });
    }
  }
  try {
    await access(join(demoDirectory, 'credentials.json'));
  } catch (error) {
    throw new Error('The demo database has a moderator, but .local/demo/credentials.json is missing. Existing data was left intact.', { cause: error });
  }
}

export async function readyAt(url) {
  const base = new URL(url);
  const [home, ready] = await Promise.all([
    fetch(base, { signal: AbortSignal.timeout(4000) }),
    fetch(new URL('/api/v1/ready', base), { signal: AbortSignal.timeout(4000) }),
  ]);
  const [html, status] = await Promise.all([home.text(), ready.json()]);
  if (!home.ok || !html.includes('id="root"') || !ready.ok || status.data?.status !== 'ready') {
    throw new Error('The React page or its proxied API readiness check did not succeed.');
  }
}

export async function startWindowsStack(root, mode, stopRequested) {
  let mongo, api, web;
  async function close() {
    await Promise.allSettled([web?.close(), api?.listening && new Promise((done) => {
      const deadline = setTimeout(() => api.closeAllConnections(), 4000);
      deadline.unref();
      api.close(() => { clearTimeout(deadline); done(); });
    })]);
    try {
      await disconnectDatabase();
    } finally {
      await mongo?.stop();
    }
  }

  function checkStop() {
    if (stopRequested()) throw new Error('Startup was stopped.');
  }

  try {
    await initializeEnvironment(root);
    process.env.FINDIT_DEMO = mode === 'demo' ? '1' : '0';
    const configured = localMongoUri(process.env.MONGODB_URI, process.env);
    const mongoUrl = new URL(configured);
    const settings = await localReplicaSettings(Number(mongoUrl.port || 27017));
    if (mongoUrl.hostname !== '127.0.0.1' || mongoUrl.searchParams.get('replicaSet') !== settings.name
        || mongoUrl.pathname === '/findit_demo'
        || (process.env.MONGO_LOCAL_PORT !== undefined && Number(process.env.MONGO_LOCAL_PORT) !== settings.port)) {
      throw new Error('Set MONGODB_URI to the normal local database on 127.0.0.1 with replicaSet=findit-local. If MONGO_LOCAL_PORT is set, the ports must match.');
    }
    const config = readConfig();
    const origin = new URL(config.trustedOrigin);
    if (config.host !== '127.0.0.1' || origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1'
        || !origin.port || config.port === Number(origin.port)) {
      throw new Error('The Windows launcher requires HOST=127.0.0.1 and APP_ORIGIN=http://127.0.0.1:<frontend-port>, with different API and frontend ports.');
    }
    checkStop();
    mongo = await startOrReuseLocalMongo(settings);
    console.info(mongo ? `Started the local MongoDB ${mongo.version} replica set.` : 'Reused this checkout’s writable MongoDB replica set.');
    checkStop();
    await connectDatabase(config.mongoUri);
    await Promise.all([initializeAuthIndexes(), initializeItemIndexes()]);
    if (mode === 'demo') await ensureDemo(root);
    checkStop();
    api = createApp({ ...config, isDatabaseConnected, isDatabaseReady }).listen(config.port, config.host);
    await once(api, 'listening');
    web = await createViteServer({ root: join(root, 'client'), server: {
      host: origin.hostname, port: Number(origin.port), strictPort: true,
      proxy: { '/api': `http://${config.host}:${config.port}` },
    } });
    await web.listen();
    await readyAt(origin.href);
    checkStop();
    return { url: origin.href, close, mongoExit: mongo?.exited };
  } catch (error) {
    await close();
    if (error.code === 'EADDRINUSE') {
      throw new Error(`A required local port is already in use (${error.port ?? 'see launcher log'}). Change the configured port or stop the service that owns it.`, { cause: error });
    }
    throw error;
  }
}
