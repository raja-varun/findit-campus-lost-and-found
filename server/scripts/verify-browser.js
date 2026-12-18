import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { createServer as createViteServer } from 'vite';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase, initializeAuthIndexes, initializeItemIndexes, isDatabaseConnected, isDatabaseReady } from '../src/config/database.js';
import { getLocalDirectory, startMongoReplica } from './mongo-replica.js';
import { verifyClaimWorkflow } from './verify-claim-workflow.js';
import { verifyAdminWorkflow } from './verify-admin-workflow.js';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

async function signUp(page, displayName = 'Campus Test Student', email = 'browser-check@example.test') {
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Create an account', exact: true }).click();
  await page.getByLabel('Display name').fill(displayName);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('Browser test fixture only!');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByText('Account created. Sign in to continue.').waitFor();
  await page.getByLabel('Password', { exact: true }).fill('Browser test fixture only!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Your account' }).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'Your account' }).waitFor();
}

async function createReport(page, { kind, title, description, location, category, image, retryImage = false }) {
  await page.getByRole('link', { name: 'Browse', exact: true }).click();
  await page.getByRole('link', { name: `Report a ${kind} item`, exact: true }).click();
  await page.getByLabel('Item title').fill(title);
  await page.getByLabel('Description').fill(description);
  await page.getByLabel('Category', { exact: true }).selectOption(category);
  await page.getByLabel('Incident date').fill('2025-11-18');
  await page.getByLabel('Location').fill(location);
  if (image) await page.getByLabel(/Item image/).setInputFiles({ name: 'report-fixture.png', mimeType: 'image/png', buffer: image });
  if (retryImage) {
    await page.route('**/api/v1/items/*/image', (route) => route.fulfill({ status: 503,
      json: { error: { code: 'DATABASE_UNAVAILABLE', message: 'Database is unavailable.' } } }), { times: 1 });
  }
  await page.getByRole('button', { name: 'Publish report' }).click();
  let savedReport;
  if (retryImage) {
    await page.getByRole('alert').filter({ hasText: 'Report saved. The image change failed.' }).waitFor();
    savedReport = await page.getByRole('link', { name: /View report/ }).getAttribute('href');
    await page.getByRole('button', { name: 'Save changes' }).click();
  }
  await page.getByText('Report published.', { exact: true }).waitFor();
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
  if (retryImage) assert.equal(new URL(page.url()).hash, savedReport);
  return page.url().split('/').at(-1);
}

async function checkReportSwitchAndRetry(page, firstId, secondId) {
  const title = page.getByLabel('Item title');
  const editReport = (id) => page.evaluate((reportId) => { globalThis.location.hash = `/my-reports/${reportId}/edit`; }, id);

  await editReport(firstId);
  await title.fill('Unsaved notebook title');
  await page.route(`**/api/v1/me/items/${secondId}`, (route) => route.abort('failed'), { times: 1 });
  await editReport(secondId);
  await page.getByRole('alert').filter({ hasText: 'Could not reach FindIt.' }).waitFor();
  assert.equal(await title.count(), 0);
  await page.getByRole('button', { name: 'Try again' }).click();
  assert.equal(await title.inputValue(), 'Green water bottle');
}

async function verifyReportWorkflow({ browser, origin, screenshots, mongo }) {
  async function capture(page, name) {
    if (!process.argv.includes('--no-screenshots')) await page.screenshot({ path: join(screenshots, name), fullPage: true });
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  page.setDefaultTimeout(12_000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(origin);
  await page.getByText('No matching reports', { exact: true }).waitFor();
  await signUp(page);
  const lostId = await createReport(page, {
    kind: 'lost', title: 'Blue studio notebook', category: 'books', location: 'Main Library',
    description: 'A navy notebook with squared pages, last seen near the windows on the first floor.',
  });
  const photo = await sharp({ create: { width: 640, height: 420, channels: 3, background: '#779b8a' } }).png().toBuffer();
  const foundId = await createReport(page, {
    kind: 'found', title: 'Green water bottle', category: 'accessories', location: 'Science Block', image: photo, retryImage: true,
    description: 'An insulated bottle left beside the benches outside the west entrance.',
  });
  assert.ok(await page.getByRole('img', { name: 'Reported item: Green water bottle' }).evaluate((image) => image.decode().then(() => image.naturalWidth > 0)));
  await capture(page, 'wp03-report-detail.png');
  await checkReportSwitchAndRetry(page, lostId, foundId);
  await createReport(page, {
    kind: 'lost', title: 'Canvas tote bag', category: 'bags', location: 'Student Centre',
    description: 'A cream canvas bag with a zipped front pocket, last seen near the café.',
  });

  await page.getByRole('link', { name: 'Browse', exact: true }).click();
  await page.getByRole('link', { name: 'Blue studio notebook', exact: true }).waitFor();
  await capture(page, 'wp03-browse.png');
  await page.getByRole('searchbox', { name: 'Search items' }).fill('studio');
  await page.getByLabel('Report type').selectOption('lost');
  await page.getByLabel('Location').fill('MAIN LIBRARY');
  await page.getByRole('button', { name: 'Search reports' }).click();
  await page.getByText('1 shown').waitFor();
  await page.getByRole('link', { name: 'Blue studio notebook', exact: true }).click();
  await page.getByRole('heading', { name: 'Blue studio notebook' }).waitFor();
  await page.getByRole('link', { name: 'My reports', exact: true }).click();
  await page.getByRole('link', { name: 'Blue studio notebook', exact: true }).waitFor();
  await capture(page, 'wp03-my-reports.png');
  await page.getByRole('link', { name: 'Blue studio notebook', exact: true }).click();
  await page.getByRole('link', { name: 'Edit report' }).click();
  await page.getByLabel('Item title').fill('Blue studio notebook, updated');
  await capture(page, 'wp03-edit-report.png');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByText('Report updated.', { exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Blue studio notebook, updated' }).waitFor();
  await page.getByRole('button', { name: 'Withdraw report' }).click();
  await page.getByRole('button', { name: 'Confirm withdrawal' }).click();
  await page.getByText('Report withdrawn.', { exact: true }).waitFor();
  await page.getByText('Withdrawn', { exact: true }).waitFor();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'My reports', exact: true }).click();
  await page.getByRole('link', { name: 'Canvas tote bag', exact: true }).click();
  await page.getByRole('button', { name: 'Mark recovered', exact: true }).click();
  await page.getByText('Report marked as recovered.', { exact: true }).waitFor();
  await page.getByText('Recovered', { exact: true }).waitFor();

  const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1 });
  await guest.goto(`${origin}/#/items/${lostId}`);
  await guest.getByRole('alert').filter({ hasText: 'Report not found.' }).waitFor();
  await guest.goto(`${origin}/#/my-reports/${foundId}`);
  await guest.getByRole('heading', { name: 'Sign in' }).waitFor();
  await guest.getByRole('link', { name: 'Browse', exact: true }).click();
  await guest.getByRole('link', { name: 'Green water bottle', exact: true }).waitFor();
  assert.equal(await guest.getByRole('link', { name: 'Blue studio notebook, updated', exact: true }).count(), 0);
  assert.ok(await guest.locator('html').evaluate((root) => root.scrollWidth <= root.clientWidth));
  await capture(guest, 'wp03-mobile.png');
  await page.getByRole('link', { name: 'Account', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByText('You are signed out.').waitFor();
  assert.deepEqual(pageErrors, []);
  console.info(`Browser verification passed against MongoDB ${mongo.version}: sign-up, sign-in, session reload, lost/found reporting, image and report load retries, editor state when switching reports, image display, search, edit, withdrawal, recovery, guest access and sign-out.`);
}

const local = await getLocalDirectory();
const root = await mkdtemp(join(local, 'browser-test-'));
const screenshots = join(local, 'screenshots');
let mongo, api, vite, browser;

try {
  mongo = await startMongoReplica({ dbPath: join(root, 'db'), name: 'findit-browser', database: 'findit_browser' });
  await connectDatabase(mongo.uri);
  await Promise.all([initializeAuthIndexes(), initializeItemIndexes()]);
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  api = createApp({ isDatabaseConnected, isDatabaseReady, trustedOrigin: origin, uploadDirectory: join(root, 'uploads') }).listen(0, '127.0.0.1');
  await once(api, 'listening');
  vite = await createViteServer({
    root: fileURLToPath(new URL('../../client/', import.meta.url)),
    server: { host: '127.0.0.1', strictPort: true, port, proxy: { '/api': `http://127.0.0.1:${api.address().port}` } },
  });
  await vite.listen();
  await mkdir(screenshots, { recursive: true });
  browser = await chromium.launch({ channel: process.env.FINDIT_BROWSER || 'msedge', headless: true });
  const workflow = process.argv.includes('--admin') ? verifyAdminWorkflow
    : process.argv.includes('--claims') ? verifyClaimWorkflow : verifyReportWorkflow;
  await workflow({ browser, origin, screenshots, mongo, signUp, createReport });
  if (!process.argv.includes('--no-screenshots')) console.info(`Screenshots saved to ${screenshots}.`);
} finally {
  try {
    await browser?.close();
    await vite?.close();
    if (api) await new Promise((done) => api.close(done));
    await disconnectDatabase();
  } finally {
    await mongo?.stop();
    const resolved = await realpath(root);
    assert.equal(dirname(resolved), local);
    assert.match(basename(resolved), /^browser-test-[A-Za-z\d]+$/);
    await rm(resolved, { recursive: true, force: true, maxRetries: 4 });
  }
}
