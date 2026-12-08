import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createGameServer } from '../server/app.mjs';

const server = await createGameServer({ metadata: { instanceId: 'local-tutorial-test', availabilityZone: 'local' }, botCount: 0, magnetBotCount: 0, foodCount: 0 });
let browser;
try {
  await server.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${server.http.address().port}`;
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : { channel: 'chrome' }) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const errors = [], requests = [], sockets = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url); await page.locator('.arena-card').waitFor();
  await page.waitForLoadState('networkidle');
  page.on('request', request => requests.push(request.url()));
  page.on('websocket', ws => sockets.push(ws.url()));
  await page.locator('#tutorial-start').click();
  await page.waitForFunction(() => document.body.classList.contains('tutorial'));
  await context.setOffline(true);
  for (const id of ['movement', 'food', 'split', 'eject', 'dash', 'eat']) {
    await page.waitForFunction(expected => document.querySelector('#tutorial-panel').dataset.step === expected, id);
    if (['movement', 'food', 'eat'].includes(id)) await page.keyboard.down('ArrowRight');
    if (id === 'split') await page.keyboard.press('Space');
    if (id === 'eject') await page.keyboard.press('KeyW');
    if (id === 'dash') { await page.keyboard.down('ArrowRight'); await page.keyboard.press('Shift'); }
    await page.waitForFunction(() => !document.querySelector('#tutorial-next').disabled, { timeout: 15000 });
    await page.keyboard.up('ArrowRight');
    assert.equal(await page.locator('#tutorial-progress').textContent(), id === 'food' ? '12 / 12' : 'Erledigt');
    await page.locator('#tutorial-next').click();
    console.log('PASS: Lokales Tutorial, Aufgabe', id);
  }
  await page.waitForFunction(() => document.body.dataset.phase === 'tutorial-complete');
  assert.equal(await page.locator('#overlay-title').textContent(), 'Tutorial abgeschlossen');
  assert.equal(server.world.players.size, 0, 'Tutorial darf keinen Arena-Spieler erzeugen');
  assert.deepEqual(requests, [], 'Nach dem Start keine HTTP-Aufrufe');
  assert.deepEqual(sockets, [], 'Tutorial darf keine WebSockets öffnen');
  await page.screenshot({ path: new URL('../test-results/tutorial-complete.png', import.meta.url).pathname });
  await page.locator('#respawn').click();
  await page.waitForFunction(() => document.querySelector('#tutorial-panel').dataset.step === 'movement');
  await page.keyboard.press('Escape');
  assert.ok((await page.locator('#overlay-text').textContent()).includes('pausiert'));
  await page.locator('#respawn').click();
  await page.screenshot({ path: new URL('../test-results/tutorial-desktop.png', import.meta.url).pathname });
  assert.deepEqual(errors, []);
  console.log('PASS: Vollständiger Durchlauf ohne Netzwerk, Neustart und lokales Pausenmenü');
  await context.setOffline(false);
  await page.keyboard.press('Escape'); await page.locator('#back-lobby').click();
  await page.locator('#lobby').waitFor({ state: 'visible' });
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const phone = await phoneContext.newPage();
  phone.on('pageerror', error => errors.push(error.message));
  await phone.goto(url); await phone.locator('.arena-card').waitFor();
  await phone.locator('#tutorial-start').tap();
  await phone.waitForFunction(() => document.body.classList.contains('tutorial'));
  const before = await phone.locator('#mass').textContent();
  assert.equal(await phone.locator('#tutorial-counter').textContent(), 'Schritt 1 / 6');
  assert.equal(await phone.locator('#touch-dash').isVisible(), true);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await phone.screenshot({ path: new URL('../test-results/tutorial-mobile.png', import.meta.url).pathname });
  const touch = await phoneContext.newCDPSession(phone);
  await phoneContext.setOffline(true);
  for (const id of ['movement', 'food', 'split', 'eject', 'dash', 'eat']) {
    await phone.waitForFunction(expected => document.querySelector('#tutorial-panel').dataset.step === expected, id);
    const moving = ['movement', 'food', 'eat'].includes(id);
    if (moving) await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 330, y: 422 }] });
    if (id === 'split') await phone.locator('#touch-split').tap();
    if (id === 'eject') await phone.locator('#touch-eject').tap();
    if (id === 'dash') await phone.locator('#touch-dash').tap();
    await phone.waitForFunction(() => !document.querySelector('#tutorial-next').disabled, null, { timeout: 15000 });
    if (moving) await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await phone.locator('#tutorial-next').tap();
  }
  await phone.waitForFunction(() => document.body.dataset.phase === 'tutorial-complete');
  assert.equal(server.world.players.size, 0);
  assert.deepEqual(errors, []);
  console.log('PASS: Vollständiges Tutorial mit Touch-Steuerung offline bei 390px');
} finally { await browser?.close(); await server.close(); }
