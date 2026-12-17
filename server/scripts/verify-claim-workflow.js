import assert from 'node:assert/strict';
import { join } from 'node:path';

export async function verifyClaimWorkflow({ browser, origin, screenshots, mongo, signUp, createReport }) {
  const evidence = 'Fixture evidence: a compass mark is etched underneath the cap.';
  const rivalEvidence = 'Fixture evidence: a small red label is beside the handle.';
  const errors = [];

  async function openAccount(name, mobile = false) {
    const page = await browser.newPage(mobile
      ? { viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1 }
      : { viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(12_000);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin);
    await signUp(page, `Test Student ${name}`, `student-${name.toLowerCase()}@browser.example.test`);
    return page;
  }

  async function submit(page, text, screenshot) {
    await page.getByRole('link', { name: 'Submit an ownership claim', exact: true }).click();
    await page.getByLabel('Private ownership evidence').fill(text);
    if (screenshot) await page.screenshot({ path: join(screenshots, screenshot), fullPage: true });
    await page.getByRole('button', { name: 'Submit claim', exact: true }).click();
    await page.getByText('Claim submitted privately.', { exact: true }).waitFor();
    await page.getByText(text, { exact: true }).waitFor();
    return page.url();
  }

  const student = await openAccount('A');
  const lost = await createReport(student, {
    kind: 'lost', title: 'Blue water bottle', description: 'A blue insulated bottle left near the library study tables.',
    location: 'Main Library', category: 'accessories',
  });
  const finder = await openAccount('B');
  const found = await createReport(finder, {
    kind: 'found', title: 'Blue bottle', description: 'Found a blue bottle near the library study tables.',
    location: 'Main Library', category: 'accessories',
  });

  await student.goto(`${origin}/#/my-reports/${lost}`);
  await student.getByRole('heading', { name: 'Potential matches' }).waitFor();
  await student.getByRole('button', { name: 'Refresh matches', exact: true }).click();
  await student.getByText('90 / 100 similarity', { exact: true }).waitFor();
  await student.getByText('Shared title words +20', { exact: true }).waitFor();
  await student.screenshot({ path: join(screenshots, 'wp04-potential-matches.png'), fullPage: true });
  await student.getByRole('link', { name: 'Blue bottle', exact: true }).click();
  const studentClaim = await submit(student, evidence, 'wp04-private-submission.png');

  const rival = await openAccount('C', true);
  await rival.goto(`${origin}/#/items/${found}`);
  const rivalClaim = await submit(rival, rivalEvidence);
  await rival.goto(studentClaim);
  await rival.getByRole('alert').filter({ hasText: 'Claim not found.' }).waitFor();
  assert.equal(await rival.getByText(evidence, { exact: true }).count(), 0);

  await finder.reload();
  await finder.getByText('Review pending ownership claims before editing or withdrawing this report.').waitFor();
  assert.equal(await finder.getByRole('link', { name: 'Edit report', exact: true }).count(), 0);
  await finder.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Claims', exact: true }).click();
  await finder.getByRole('link', { name: 'Received claims', exact: true }).click();
  const studentRow = finder.getByRole('listitem').filter({ hasText: 'Test Student A' });
  await studentRow.getByText('Pending', { exact: true }).waitFor();
  await finder.getByRole('listitem').filter({ hasText: 'Test Student C' }).getByText('Pending', { exact: true }).waitFor();
  await finder.screenshot({ path: join(screenshots, 'wp04-received-claims.png'), fullPage: true });
  await studentRow.getByRole('link', { name: 'Blue bottle' }).click();
  await finder.getByText(evidence, { exact: true }).waitFor();
  await finder.getByRole('button', { name: 'Accept claim', exact: true }).click();
  await finder.getByLabel('Private review note (optional)').fill('Fixture evidence matches the item.');
  await finder.screenshot({ path: join(screenshots, 'wp04-review-claim.png'), fullPage: true });
  await finder.getByRole('button', { name: 'Confirm acceptance', exact: true }).click();
  await finder.getByText('Claim accepted.', { exact: true }).waitFor();
  await finder.getByRole('link', { name: 'Open report for recovery' }).click();
  await finder.getByRole('button', { name: 'Mark recovered', exact: true }).click();
  await finder.getByText('Report marked as recovered.', { exact: true }).waitFor();
  await finder.getByText('Recovered', { exact: true }).waitFor();

  await student.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Claims', exact: true }).click();
  await student.getByRole('listitem').getByText('Accepted', { exact: true }).waitFor();
  await student.getByRole('link', { name: 'Blue bottle', exact: true }).click();
  await student.getByText('Item recovered.', { exact: true }).waitFor();
  await student.screenshot({ path: join(screenshots, 'wp04-recovered.png'), fullPage: true });

  await rival.goto(rivalClaim);
  await rival.getByText('Rejected', { exact: true }).waitFor();
  assert.equal(await rival.getByText(evidence, { exact: true }).count(), 0);
  assert.equal(await rival.getByText('Claim submitted privately.', { exact: true }).count(), 0);
  assert.ok(await rival.locator('html').evaluate((root) => root.scrollWidth <= root.clientWidth));
  await rival.screenshot({ path: join(screenshots, 'wp04-mobile-claim.png'), fullPage: true });
  assert.deepEqual(errors, []);
  console.info(`Claims browser workflow passed on MongoDB ${mongo.version} with three isolated accounts: matching, private submission, received review, acceptance, competing rejection, recovery and unauthorized access denial.`);
}
