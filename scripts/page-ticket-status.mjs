#!/usr/bin/env node
// Prints the status the page shows for one ticket, read from the rendered UI (headless system Chrome).
// usage: node scripts/page-ticket-status.mjs <url> <bet title> <ticket id>
// Exits 0 and prints the ticket's row text; exits 1 if the bet or ticket is not on the page.
import { chromium } from 'playwright-core';

const [url, betTitle, ticketId] = process.argv.slice(2);
if (!url || !betTitle || !ticketId) {
  console.error('usage: page-ticket-status.mjs <url> <bet title> <ticket id>');
  process.exit(2);
}
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.getByRole('button', { name: betTitle, exact: true }).first().click({ timeout: 10_000 });
  const item = page.locator('table.rows li', { has: page.getByRole('link', { name: ticketId, exact: true }) }).first();
  await item.waitFor({ timeout: 10_000 });
  const text = (await item.innerText()).replace(/\s+/g, ' ').trim();
  console.log(JSON.stringify({ ticket: ticketId, row: text, pageErrors: errors }));
} catch (e) {
  console.error(String(e));
  process.exitCode = 1;
} finally {
  await browser.close();
}
