import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, readdir, realpath } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';

export async function getLocalDirectory() {
  const project = await realpath(resolve(import.meta.dirname, '../..'));
  const directory = join(project, '.local');
  await mkdir(directory, { recursive: true });
  if (await realpath(directory) !== directory) throw new Error('Expected .local inside the FindIt workspace.');
  return directory;
}

async function findMongod() {
  if (process.env.MONGOD_PATH) return process.env.MONGOD_PATH;
  if (process.platform !== 'win32') return 'mongod';

  const installs = join(process.env.ProgramFiles || 'C:\\Program Files', 'MongoDB', 'Server');
  const versions = existsSync(installs) ? await readdir(installs) : [];
  versions.sort((left, right) => right.localeCompare(left, 'en', { numeric: true }));
  const executable = versions.map((version) => join(installs, version, 'bin', 'mongod.exe')).find(existsSync);
  return executable || 'mongod.exe';
}

async function checkPort(port) {
  const probe = createServer().listen(port, '127.0.0.1');
  await once(probe, 'listening');
  const availablePort = probe.address().port;
  await new Promise((done) => probe.close(done));
  return availablePort;
}

export async function startMongoReplica({ dbPath, port = 0, name, database }) {
  const availablePort = await checkPort(port);
  const executable = await findMongod();
  await mkdir(dbPath, { recursive: true });
  if (await realpath(dbPath) !== dbPath) throw new Error('Expected the MongoDB data directory inside .local.');

  const logPath = join(dbPath, 'mongod.log');
  const child = spawn(executable, [
    '--dbpath', dbPath, '--bind_ip', '127.0.0.1', '--port', String(availablePort),
    '--replSet', name, '--logpath', logPath, '--logappend',
  ], { windowsHide: true, stdio: 'ignore' });

  let outcome;
  const exited = new Promise((done) => {
    child.once('exit', (code, signal) => { outcome = { code, signal }; done(outcome); });
    child.once('error', (error) => { outcome = { error }; done(outcome); });
  });

  const address = `127.0.0.1:${availablePort}`;
  const uri = `mongodb://${address}/${database}?replicaSet=${name}`;
  const client = new mongoose.mongo.MongoClient(`mongodb://${address}/admin?directConnection=true`, {
    serverSelectionTimeoutMS: 600,
  });
  let ownsConnection = false;
  let stopping;

  async function shutdown() {
    if (!outcome && child.pid) {
      const fallback = setTimeout(() => child.kill(), 4000);
      try {
        if (ownsConnection) await client.db('admin').command({ shutdown: 1, force: true }, { timeoutMS: 2000 });
        else child.kill();
      } catch {
        // MongoDB closes the socket when it shuts down.
      }
      await exited;
      clearTimeout(fallback);
    }
    await client.close();
  }

  function stop() {
    stopping ??= shutdown();
    return stopping;
  }

  function checkProcess() {
    if (outcome?.error?.code === 'ENOENT') throw new Error('MongoDB Server is required. Install it or set MONGOD_PATH.');
    if (outcome) throw new Error(`mongod did not stay running. Check ${logPath}.`);
  }

  try {
    for (let attempt = 0; ; attempt++) {
      checkProcess();
      try {
        await client.connect();
        break;
      } catch (error) {
        checkProcess();
        if (attempt >= 20) throw new Error(`Could not reach mongod. Check ${logPath}.`, { cause: error });
        await delay(250);
      }
    }

    const admin = client.db('admin');
    const { pid } = await admin.command({ serverStatus: 1 });
    if (Number(pid) !== child.pid) throw new Error(`Another process is listening on ${address}.`);
    ownsConnection = true;

    try {
      await admin.command({ replSetInitiate: { _id: name, members: [{ _id: 0, host: address }] } });
    } catch (error) {
      if (error.codeName !== 'AlreadyInitialized') throw error;
    }

    for (let attempt = 0; ; attempt++) {
      checkProcess();
      const hello = await admin.command({ hello: 1 });
      if (hello.setName === name && hello.isWritablePrimary) break;
      if (attempt >= 80) throw new Error(`Replica set did not become writable. Check ${logPath}.`);
      await delay(250);
    }
    const { version } = await admin.command({ buildInfo: 1 });
    return { uri, version, stop, exited };
  } catch (error) {
    await stop();
    throw error;
  }
}
