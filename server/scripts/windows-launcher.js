import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, open, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createConnection, createServer } from 'node:net';
import { isAbsolute, join, relative, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(import.meta.url);
const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
const local = join(root, '.local');
const controlFile = join(local, 'launcher-control.json');
const logFile = join(local, 'launcher.log');
const pipe = `\\\\.\\pipe\\FindIt-${createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 24)}`;
const startupTimeout = 90_000;

async function checkRequirements() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || major === 23 || (major === 22 && minor < 13)) throw new Error('Use Node.js 24 LTS or Node.js 22.13 or newer in the 22.x line.');
  if (spawnSync('where.exe', ['npm.cmd'], { windowsHide: true, stdio: 'ignore' }).status !== 0) {
    throw new Error('npm.cmd is required. Install Node.js with npm and reopen your terminal.');
  }
  for (const [workspace, packages] of [
    ['client', ['vite', '@vitejs/plugin-react']],
    ['server', ['express', 'mongoose', 'multer', 'sharp', 'express-rate-limit']],
  ]) {
    const resolve = createRequire(join(root, workspace, 'package.json')).resolve;
    for (const name of packages) {
      try {
        const path = relative(root, await realpath(resolve(name)));
        if (isAbsolute(path) || path.startsWith(`..${sep}`)) throw new Error('Resolved outside this checkout.');
      } catch (cause) {
        throw new Error(`Project dependency ${name} is missing from this checkout. Run npm ci from the FindIt folder, then launch again.`, { cause });
      }
    }
  }
  await mkdir(local, { recursive: true });
  if (await realpath(local) !== local) throw new Error('Expected .local inside this checkout.');
}

async function control(action) {
  let token;
  try {
    token = JSON.parse(await readFile(controlFile, 'utf8')).token;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
  return new Promise((resolve) => {
    const socket = createConnection(pipe);
    let response = '';
    socket.setEncoding('utf8');
    socket.setTimeout(2500, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('connect', () => socket.write(`${JSON.stringify({ action, token })}\n`));
    socket.on('data', (chunk) => {
      response += chunk;
      if (response.length > 4096) socket.destroy();
    });
    socket.on('close', () => {
      try { resolve(JSON.parse(response)); } catch { resolve(null); }
    });
  });
}

async function supervise(mode) {
  const token = randomBytes(32).toString('hex');
  let stopped = false;
  let finish;
  const stop = new Promise((resolve) => { finish = resolve; });
  let stack;
  let controlOwned = false;
  let status = { phase: 'starting', mode };
  const stopNow = () => {
    stopped = true;
    status = { phase: 'stopping', mode };
    finish();
  };

  const controller = createServer((socket) => {
    socket.setEncoding('utf8');
    socket.setTimeout(2500, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    let input = '';
    socket.on('data', (chunk) => {
      input += chunk;
      if (input.length > 512) { socket.destroy(); return; }
      if (!input.includes('\n')) return;
      try {
        const request = JSON.parse(input);
        if (request.token !== token || !['status', 'stop'].includes(request.action)) { socket.destroy(); return; }
        if (request.action === 'stop') stopNow();
        socket.end(JSON.stringify(status));
      } catch {
        socket.destroy();
      }
    });
  });

  try {
    controller.listen(pipe);
    await once(controller, 'listening');
    controlOwned = true;
    await writeFile(controlFile, JSON.stringify({ token }), { mode: 0o600 });
    process.once('SIGINT', stopNow);
    process.once('SIGTERM', stopNow);
    const { startWindowsStack } = await import('./windows-stack.js');
    stack = await startWindowsStack(root, mode, () => stopped);
    if (!stopped) status = { phase: 'ready', mode, url: stack.url };
    console.info(`FindIt ${mode} is ready at ${stack.url}`);
    await Promise.race([stop, stack.mongoExit?.then(() => {
      if (!stopped) throw new Error('The MongoDB process exited unexpectedly. Restart FindIt after reviewing its log.');
    }) ?? stop]);
  } finally {
    try {
      await stack?.close();
    } finally {
      if (controlOwned) {
        await unlink(controlFile).catch(() => {});
        await new Promise((done) => controller.close(done));
      }
    }
  }
}

async function start(mode) {
  await checkRequirements();
  let current = await control('status');
  let exited = false;
  if (!current) {
    const log = await open(logFile, 'a');
    try {
      await log.appendFile(`\n[${new Date().toISOString()}] Starting FindIt ${mode}\n`);
      const child = spawn(process.execPath, [script, 'supervise', mode], {
        cwd: root, detached: true, windowsHide: true, stdio: ['ignore', log.fd, log.fd],
      });
      await once(child, 'spawn');
      child.once('exit', () => { exited = true; });
      child.unref();
    } finally {
      await log.close();
    }
  }

  const deadline = Date.now() + startupTimeout;
  while (Date.now() < deadline) {
    current ??= await control('status');
    if (current && current.mode !== mode) throw new Error('FindIt is running in the other mode. Run STOP-FINDIT.bat before switching.');
    if (current?.phase === 'ready') {
      const { readyAt } = await import('./windows-stack.js');
      try {
        await readyAt(current.url);
      } catch (error) {
        throw new Error('The launcher is running, but readiness failed. Check MongoDB and restart with STOP-FINDIT.bat.', { cause: error });
      }
      console.info(`FindIt ${mode} is ready at ${current.url}`);
      if (mode === 'demo') console.info('Demo sign-ins are in .local/demo/credentials.json.');
      if (process.env.FINDIT_NO_BROWSER !== '1') {
        const browser = spawn('explorer.exe', [current.url], { detached: true, windowsHide: true, stdio: 'ignore' });
        await once(browser, 'spawn');
        browser.unref();
      }
      return;
    }
    if (exited && !current) break;
    current = null;
    await delay(350);
  }
  const tail = (await readFile(logFile, 'utf8').catch(() => '')).trim().split(/\r?\n/).slice(-8).join('\n');
  if (tail) console.error(tail);
  throw new Error(`FindIt did not become ready. Inspect ${logFile}.`);
}

async function stop() {
  if (!await control('stop')) {
    console.info('No FindIt launcher is running for this checkout. Manually started services are left alone.');
    return;
  }
  const deadline = Date.now() + startupTimeout;
  while (Date.now() < deadline) {
    if (!await control('status')) { console.info('FindIt stopped.'); return; }
    await delay(300);
  }
  throw new Error(`FindIt is still shutting down. Inspect ${logFile}.`);
}

try {
  if (process.platform !== 'win32') throw new Error('Use the portable npm commands in HOW-TO-RUN.md on this operating system.');
  const [action, mode] = process.argv.slice(2);
  if (action === 'supervise' && ['start', 'demo'].includes(mode)) await supervise(mode);
  else if (action === 'stop') await stop();
  else if (['start', 'demo'].includes(action)) await start(action);
  else throw new Error('Use START-FINDIT.bat, START-DEMO.bat or STOP-FINDIT.bat.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
