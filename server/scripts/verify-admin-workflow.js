import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);
const mainNav = (page) => page.getByRole('navigation', { name: 'Main navigation' });
const evidence = 'Browser fixture evidence: the bottle loop has a silver repair.';

function contrast(foreground, background) {
  const luminance = (color) => color.match(/\d+(?:\.\d+)?/g).slice(0, 3).map((channel) => {
    const value = Number(channel) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

async function checkContrast(element) {
  const { color, background } = await element.evaluate((node) => {
    const style = node.ownerDocument.defaultView.getComputedStyle(node);
    return { color: style.color, background: style.backgroundColor };
  });
  assert.ok(contrast(color, background) >= 4.5, `Insufficient text contrast for ${color} on ${background}`);
}

export async function verifyAdminWorkflow({ browser, origin, screenshots, mongo, signUp, createReport }) {
  const pageErrors = [];
  async function openPage(width = 1440) {
    const page = await browser.newPage({ baseURL: origin, viewport: { width, height: width < 600 ? 844 : 980 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(15_000);
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(origin);
    return page;
  }

  async function asset(name) {
    return sharp(fileURLToPath(new URL(`../demo-assets/${name}.webp`, import.meta.url))).png().toBuffer();
  }

  const student = await openPage();
  await signUp(student, 'Student Fixture', 'student@wp05.example.test');
  const lost = await createReport(student, { kind: 'lost', title: 'Teal insulated water bottle', description: 'A teal bottle last seen by the library window.', location: 'Main Library', category: 'accessories' });
  const reporter = await openPage();
  await signUp(reporter, 'Reporter Fixture', 'reporter@wp05.example.test');
  const found = await createReport(reporter, { kind: 'found', title: 'Teal water bottle', description: 'A bottle found by the windows in the main library.', location: 'Main Library', category: 'accessories', image: await asset('bottle') });
  await createReport(reporter, { kind: 'lost', title: 'Navy zippered notebook', description: 'Last seen on the stone table after the studio session.', location: 'Design Studio', category: 'books', image: await asset('notebook') });
  await createReport(reporter, { kind: 'found', title: 'Mustard folding umbrella', description: 'A folding umbrella left on the bench by the gate.', location: 'North Gate', category: 'accessories', image: await asset('umbrella') });

  await student.goto(`${origin}/#/my-reports/${lost}`);
  await student.getByRole('button', { name: 'Refresh matches' }).click();
  await student.getByRole('link', { name: 'Teal water bottle', exact: true }).waitFor();
  await student.screenshot({ path: join(screenshots, 'wp05-desktop-matches.png'), fullPage: true });
  await student.getByRole('link', { name: 'Teal water bottle', exact: true }).click();
  await student.getByRole('link', { name: 'Submit an ownership claim', exact: true }).click();
  await student.getByLabel('Private ownership evidence').fill(evidence);
  await student.getByRole('button', { name: 'Submit claim', exact: true }).click();
  await student.getByText(evidence, { exact: true }).waitFor();
  const claimUrl = student.url();
  await student.screenshot({ path: join(screenshots, 'wp05-desktop-claim.png'), fullPage: true });

  const guest = await openPage();
  await guest.getByRole('link', { name: 'Teal water bottle', exact: true }).waitFor();
  await guest.getByRole('img', { name: 'Reported item: Teal water bottle' }).evaluate((image) => image.decode());
  await guest.keyboard.press('Tab');
  assert.ok(await guest.getByRole('link', { name: 'Skip to content' }).evaluate((link) => link.matches(':focus-visible')));
  await guest.keyboard.press('Enter');
  assert.ok(await guest.locator('#main-content').evaluate((main) => main.matches(':focus')));
  await guest.keyboard.press('Tab');
  const primary = guest.getByRole('link', { name: 'Report a lost item', exact: true });
  assert.ok(await primary.evaluate((link) => link.matches(':focus-visible') && link.ownerDocument.defaultView.getComputedStyle(link).outlineStyle === 'solid'));
  await checkContrast(primary);
  await checkContrast(guest.locator('html'));
  await guest.mouse.click(8, 80);
  assert.ok(await guest.getByRole('link', { name: 'Skip to content' }).evaluate((link) => link.ownerDocument.defaultView.getComputedStyle(link).opacity === '0'));
  await guest.screenshot({ path: join(screenshots, 'wp05-desktop-browse.png'), fullPage: true });

  const moderatorEmail = 'moderator@wp05.example.test';
  const moderator = await openPage();
  await signUp(moderator, 'Moderator Fixture', moderatorEmail);
  const script = fileURLToPath(new URL('./provision-admin.js', import.meta.url));
  await run(process.execPath, [script, moderatorEmail], {
    env: { ...process.env, NODE_ENV: 'development', MONGODB_URI: mongo.uri, APP_ORIGIN: origin, HOST: '127.0.0.1', FINDIT_DEMO: '0' },
  });
  await moderator.reload();
  await mainNav(moderator).getByRole('link', { name: 'Moderation' }).click();
  await moderator.getByRole('heading', { name: 'Report moderation' }).waitFor();
  await checkContrast(moderator.locator('.admin-heading'));
  assert.equal((await student.request.get('/api/v1/admin/items')).status(), 403);
  assert.equal(await mainNav(student).getByRole('link', { name: 'Moderation' }).count(), 0);
  await student.goto(`${origin}/#/admin`);
  await student.getByRole('heading', { name: 'Administrator access required' }).waitFor();
  await moderator.getByRole('heading', { name: 'Teal water bottle', exact: true }).waitFor();
  await moderator.screenshot({ path: join(screenshots, 'wp05-desktop-moderation.png'), fullPage: true });

  await moderator.getByRole('searchbox', { name: 'Search reports' }).fill('Teal water');
  await moderator.getByRole('button', { name: 'Apply filters' }).click();
  await moderator.getByRole('button', { name: 'Hide report: Teal water bottle', exact: true }).click();
  const reason = moderator.getByLabel('Moderation reason');
  await reason.waitFor();
  assert.ok(await reason.evaluate((input) => input.matches(':focus')));
  await reason.fill('Fixture review requested before public display.');
  await moderator.keyboard.press('Tab');
  assert.ok(await moderator.getByRole('button', { name: 'Confirm hide' }).evaluate((button) => button.matches(':focus-visible')));
  await moderator.keyboard.press('Enter');
  await moderator.getByText('Report hidden.', { exact: true }).waitFor();
  assert.equal((await guest.request.get(`/api/v1/items/${found}/image`)).status(), 404);
  assert.equal((await guest.request.get(`/api/v1/items/${found}`)).status(), 404);
  assert.equal((await reporter.request.get(`/api/v1/me/items/${found}/image`)).status(), 200);
  await student.goto(`${origin}/#/my-reports/${lost}`);
  await student.getByText('No potential matches yet. Check back as new reports are added.').waitFor();
  await moderator.goto(claimUrl);
  await moderator.getByRole('alert').filter({ hasText: 'Claim not found.' }).waitFor();
  assert.equal(await moderator.getByText(evidence, { exact: true }).count(), 0);

  await mainNav(moderator).getByRole('link', { name: 'Moderation' }).click();
  await moderator.getByLabel('Visibility', { exact: true }).selectOption('hidden');
  await moderator.getByRole('button', { name: 'Apply filters' }).click();
  await moderator.getByRole('button', { name: 'Restore report: Teal water bottle', exact: true }).click();
  await moderator.getByLabel('Moderation reason').fill('Fixture review complete and report cleared.');
  await moderator.getByRole('button', { name: 'Confirm restore', exact: true }).click();
  await moderator.getByText('Report restored.', { exact: true }).waitFor();
  assert.equal((await guest.request.get(`/api/v1/items/${found}/image`)).status(), 200);
  await moderator.getByRole('button', { name: 'Moderation history', exact: true }).click();
  await moderator.getByText('Fixture review complete and report cleared.', { exact: true }).waitFor();
  await moderator.getByText('Fixture review requested before public display.', { exact: true }).waitFor();
  await moderator.screenshot({ path: join(screenshots, 'wp05-desktop-history.png'), fullPage: true });

  await moderator.setViewportSize({ width: 390, height: 844 });
  await moderator.getByRole('button', { name: 'Reports', exact: true }).click();
  await moderator.getByLabel('Visibility', { exact: true }).selectOption('');
  await moderator.getByRole('button', { name: 'Apply filters' }).click();
  await moderator.getByRole('heading', { name: 'Teal water bottle', exact: true }).waitFor();
  assert.ok(await moderator.locator('html').evaluate((root) => root.scrollWidth <= root.clientWidth));
  await moderator.screenshot({ path: join(screenshots, 'wp05-mobile-moderation.png'), fullPage: true });
  const mobile = await openPage(390);
  await mobile.getByRole('link', { name: 'Teal water bottle', exact: true }).waitFor();
  assert.ok(await mobile.locator('html').evaluate((root) => root.scrollWidth <= root.clientWidth));
  await mobile.screenshot({ path: join(screenshots, 'wp05-mobile-browse.png'), fullPage: true });
  await mainNav(mobile).getByRole('link', { name: 'Sign in', exact: true }).click();
  await mobile.getByLabel('Email address').waitFor();
  await mobile.screenshot({ path: join(screenshots, 'wp05-mobile-account.png'), fullPage: true });
  assert.deepEqual(pageErrors, []);
  console.info(`Moderation browser workflow passed on MongoDB ${mongo.version}: local provisioning, admin access, keyboard focus and activation, sampled text contrast, hide/restore, protected images and matches, claim privacy, history and mobile reflow.`);
}
