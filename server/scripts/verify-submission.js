import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { demoDirectory } from '../src/config/local-demo.js';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core/axe.min.js');
const screenshotDirectory = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url));
const origin = process.env.FINDIT_QUALIFY_ORIGIN || 'http://127.0.0.1:5173';
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const credentials = JSON.parse(await readFile(join(demoDirectory, 'credentials.json'), 'utf8'));
const auditResults = [];
const browser = await chromium.launch({ channel: process.env.FINDIT_BROWSER || 'msedge', headless: true });

async function openPage(email, mobile = false) {
  const page = await browser.newPage({ baseURL: origin, viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
  page.setDefaultTimeout(12_000);
  if (email) {
    const account = credentials.find((entry) => entry.email === email);
    assert.ok(account, 'Expected fictional demo account.');
    const response = await page.request.post('/api/v1/auth/login', { headers: { Origin: origin }, data: { email: account.email, password: account.password } });
    assert.equal(response.status(), 200, 'The demo must be running for fixture sign-in.');
  }
  return page;
}

async function audit(page, name, capture = true) {
  assert.ok(await page.locator('html').evaluate((root) => root.scrollWidth <= root.clientWidth), `Horizontal overflow on ${name}`);
  for (const image of await page.locator('main img').all()) {
    assert.ok((await image.getAttribute('alt'))?.trim(), `Missing image alternative text on ${name}`);
    await image.evaluate(async (element) => { element.loading = 'eager'; await element.decode(); });
  }
  await page.addScriptTag({ path: axePath });
  const result = await page.evaluate(async () => {
    const { violations, incomplete, passes } = await globalThis.axe.run({
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return {
      passes: passes.length, incomplete: incomplete.map(({ id }) => id),
      violations: violations.map(({ id, impact, nodes }) => ({ id, impact, targets: nodes.map(({ target }) => target) })),
    };
  });
  auditResults.push({ screen: name, ...result });
  if (capture) await page.screenshot({ path: join(screenshotDirectory, `${name}.png`), fullPage: true, animations: 'disabled' });
}

try {
  await mkdir(screenshotDirectory, { recursive: true });
  const guest = await openPage();
  await guest.goto('/#/');
  await guest.getByRole('link', { name: 'Teal water bottle', exact: true }).waitFor();
  await audit(guest, '01-public-browse');

  const student = await openPage('mira@findit.example.test');
  await student.goto('/#/report/lost');
  const titleInput = student.getByLabel('Item title');
  await titleInput.waitFor();
  assert.equal(await titleInput.getAttribute('required'), '');
  await audit(student, '02-report-creation');

  await student.goto('/#/my-reports');
  const ownReport = student.getByRole('link', { name: 'Teal insulated water bottle' });
  await ownReport.waitFor();
  await audit(student, '06-my-reports');
  await ownReport.click();
  const match = student.getByRole('link', { name: 'Teal water bottle', exact: true });
  await match.waitFor();
  await audit(student, '03-report-and-matches');

  await student.goto('/#/');
  await student.getByRole('link', { name: 'Navy zippered notebook', exact: true }).click();
  await student.getByRole('link', { name: 'Submit an ownership claim', exact: true }).click();
  await student.getByLabel('Private ownership evidence').waitFor();
  await audit(student, '04-private-claim-form');

  const reporter = await openPage('sam@findit.example.test');
  await reporter.goto('/#/claims/received');
  await reporter.getByRole('link', { name: 'Teal water bottle', exact: true }).first().waitFor();
  await audit(reporter, '05-received-claims');

  const moderator = await openPage('moderator@findit.example.test');
  await moderator.goto('/#/admin');
  await moderator.getByRole('heading', { name: 'Duplicate studio notebook report' }).waitFor();
  await audit(moderator, '07-admin-moderation');
  await moderator.getByRole('button', { name: 'Hide report: Teal water bottle', exact: true }).click();
  await moderator.getByLabel('Moderation reason').waitFor();
  await audit(moderator, 'moderation-reason-dialog', false);

  const mobile = await openPage(null, true);
  await mobile.goto('/#/');
  await mobile.getByRole('link', { name: 'Teal water bottle', exact: true }).waitFor();
  await audit(mobile, '08-mobile-browse');
  await mobile.getByRole('link', { name: 'Sign in', exact: true }).click();
  await mobile.getByLabel('Email address').fill('missing@findit.example.test');
  await mobile.getByLabel('Password').fill('Browser fixture rejected password!');
  await mobile.getByRole('button', { name: 'Sign in', exact: true }).click();
  await mobile.getByRole('alert').filter({ hasText: 'Email or password is incorrect.' }).waitFor();
  await audit(mobile, 'mobile-sign-in-error', false);
  await mobile.getByRole('button', { name: 'Create an account', exact: true }).click();
  await mobile.getByLabel('Display name').waitFor();
  await audit(mobile, 'mobile-registration', false);

  console.info(`axe-core ${require('axe-core/package.json').version}`);
  for (const result of auditResults) console.info(JSON.stringify(result));
  assert.ok(auditResults.every(({ violations }) => violations.length === 0), 'Review the automated accessibility violations above.');
  console.info(`Audited ${auditResults.length} rendered views. Submission screenshots saved to ${screenshotDirectory}.`);
} finally {
  await browser.close();
}
