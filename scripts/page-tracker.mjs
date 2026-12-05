#!/usr/bin/env node
// Prints the outcome bet tracker's text for one bet, read from the rendered UI (headless system Chrome), and checks it
// names the initiative, the explore project, the deliverable project and the ticket with a Linear status.
// usage: node scripts/page-tracker.mjs <url> <bet title> <ticket id> <name prefix>
import { chromium } from 'playwright-core';

const [url, betTitle, ticketId, prefix] = process.argv.slice(2);
if (!url || !betTitle || !ticketId || !prefix) {
  console.error('usage: page-tracker.mjs <url> <bet title> <ticket id> <name prefix>');
  process.exit(2);
}
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.getByRole('button', { name: betTitle, exact: true }).first().click({ timeout: 10_000 });
  const tracker = page.getByRole('region', { name: 'Outcome bet tracker' });
  await tracker.waitFor({ timeout: 10_000 });
  if (process.env.SHOT) await tracker.screenshot({ path: process.env.SHOT });
  const text = (await tracker.innerText()).replace(/\s+/g, ' ').trim();
  const missing = [`${prefix} · bet`, `${prefix} · bet · explore`, `${prefix} · deliverable`, ticketId, 'implementing'].filter((s) => !text.includes(s));
  const ticket = page.locator('section.tracker li.ticket', { has: page.getByRole('link', { name: ticketId, exact: true }) }).first();
  const status = (await ticket.innerText()).replace(/\s+/g, ' ').trim();
  if (/no observed status/.test(status)) missing.push(`${ticketId} status`);
  console.log(JSON.stringify({ missing, ticket: status, pageErrors: errors, text }));
  if (missing.length || errors.length) process.exitCode = 1;
} catch (e) {
  console.error(String(e));
  process.exitCode = 1;
} finally {
  await browser.close();
}
