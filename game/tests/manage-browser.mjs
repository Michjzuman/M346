// Echter Browser: Verwaltungsliste entfernt Bots und, mit Admin-Schlüssel, echte Spieler.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createGameServer } from '../server/app.mjs';

const out = new URL('../test-results/', import.meta.url);
await mkdir(out, { recursive: true });
const metadata = { instanceId: 'local', availabilityZone: 'local' };
const arena = await createGameServer({ mode: 'arena', metadata, foodCount: 100, botCount: 6, demoControls: true, adminKey: 'geheim-123456' });
await arena.listen(0, '127.0.0.1');
const web = await createGameServer({ mode: 'web', metadata, demoControls: true, arenas: [{ id: 'a', name: 'Arena 1', endpoint: `http://127.0.0.1:${arena.http.address().port}` }] });
await web.listen(0, '127.0.0.1');
let browser;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : { channel: 'chrome' }) });
  const errors = [];
  const join = async (name, viewport) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${web.http.address().port}`);
    await page.locator('.arena-card').first().waitFor();
    await page.locator('#nickname').fill(name); await page.locator('#play').click();
    await page.waitForFunction(() => document.body.dataset.phase === 'playing');
    for (const player of arena.world.players.values()) player.protectedUntil = Infinity;
    return page;
  };
  const admin = await join('Admin', { width: 1280, height: 800 }), guest = await join('Gast-B', { width: 390, height: 844 });
  const row = text => admin.locator('#manage-list li', { hasText: text });
  await admin.locator('#manage-open').click();
  await row('Gast-B').waitFor();
  assert.equal(await admin.locator('#manage-list li').count(), 9);
  assert.equal(await row('Admin').locator('button').count(), 0, 'Man entfernt sich nicht selbst');
  const bot = arena.world.players.get('bot-0').name;
  await admin.getByRole('button', { name: bot + ' entfernen', exact: true }).click();
  await admin.waitForFunction(() => document.querySelectorAll('#manage-list li').length === 8);
  assert.ok(!arena.world.players.has('bot-0'));
  await admin.screenshot({ path: new URL('manage-desktop.png', out).pathname });
  await row('Gast-B').locator('button').click();
  await admin.waitForFunction(() => document.querySelector('#toast').textContent.includes('Admin-Schlüssel'));
  await admin.locator('#admin-key').fill('geheim-123456');
  await row('Gast-B').locator('button').click();
  await guest.waitForFunction(() => document.body.dataset.phase === 'lobby');
  assert.equal(await guest.locator('#lobby-error').textContent(), 'Du wurdest aus der Arena entfernt.');
  await guest.locator('#play').click();
  await guest.waitForFunction(() => document.body.dataset.phase === 'playing');
  await guest.locator('#manage-open').click();
  await guest.locator('#manage-list li').first().waitFor();
  await guest.screenshot({ path: new URL('manage-mobile.png', out).pathname });
  assert.deepEqual(errors, []);
  console.log('PASS: Bots und Spieler einzeln entfernen (Desktop und Mobile)');
} finally { await browser?.close(); await web.close(); await arena.close(); }
