// Echte Browser, echte HTTP-/WebSocket-Verbindungen. Kollisions-/Tod-Fixture ist ausdrücklich kein echter Spielrekord.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createGameServer } from '../server/app.mjs';
import { addPlayer } from '../server/engine.mjs';

const servers = [];
const out = new URL('../test-results/', import.meta.url);
await mkdir(out, { recursive: true });
let browser;
try {
  for (const id of ['a', 'b', 'c']) {
    const arena = await createGameServer({ mode: 'arena', arenaId: id, metadata: { instanceId: 'local-' + id, availabilityZone: 'local' }, foodCount: 300, botCount: 3, demoControls: true });
    await arena.listen(0, '127.0.0.1'); servers.push(arena);
  }
  const web = await createGameServer({ mode: 'web', metadata: { instanceId: 'local-web', availabilityZone: 'local' }, demoControls: true,
    arenas: servers.map((s, i) => ({ id: ['a', 'b', 'c'][i], name: 'Arena 0' + (i + 1), endpoint: `http://127.0.0.1:${s.http.address().port}` })) });
  await web.listen(0, '127.0.0.1'); servers.push(web);
  const url = `http://127.0.0.1:${web.http.address().port}`;
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : { channel: 'chrome' }) });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const a = await context.newPage(), b = await context.newPage();
  const errors = [];
  for (const page of [a, b]) page.on('pageerror', error => errors.push(error.message));
  await a.goto(url);
  await a.locator('.arena-card').first().waitFor();
  assert.equal(await a.locator('.arena-card').count(), 3);
  assert.equal(await a.locator('.preview').count(), 0, 'Spielvorschau muss entfernt sein');
  await a.waitForFunction(() => document.title === 'cloud-arena · Multiplayer');
  assert.equal(await a.locator('[data-title]').textContent(), 'cloud-arena');
  assert.equal(await a.locator('h1').innerText(), 'Arena auswählen.\nSpiel starten.');
  assert.ok(await a.locator('.arena-bar').evaluateAll(bars => bars.every(bar => {
    const own = bar.getBoundingClientRect(), card = bar.closest('.arena-card').getBoundingClientRect();
    return own.bottom <= card.bottom && own.height <= 3;
  })), 'Fortschrittsbalken dürfen keine Buttons überdecken');
  await a.screenshot({ path: new URL('lobby-desktop.png', out).pathname, fullPage: true });
  console.log('PASS: Drei Arenas im Desktop-Lobby sichtbar');
  await a.locator('#nickname').fill('Browser-A');
  await a.locator('#play').click();
  await a.locator('#hud').waitFor({ state: 'visible' });
  await a.waitForFunction(() => document.body.dataset.phase === 'playing');
  const player = () => [...servers[0].world.players.values()].find(p => p.name === 'Browser-A');
  await a.waitForTimeout(150);
  player().protectedUntil = 1000;
  const beforeX = player().cells[0].x;
  await a.mouse.move(1050, 500);
  await a.waitForTimeout(500);
  assert.ok(player().cells[0].x > beforeX + 25, 'Maus muss serverseitige Bewegung auslösen');
  await a.keyboard.press('Space');
  await a.waitForFunction(() => document.querySelector('#cell-count').textContent.includes('2'));
  await a.keyboard.press('Shift');
  await a.waitForFunction(() => document.querySelector('#dash-status').textContent.includes('Dash in'));
  assert.ok(Number.isFinite(player().dashAt));
  assert.equal(await a.locator('#dash-button').isDisabled(), true);
  console.log('PASS: Echte Mauseingabe, Teilung und Shift-Dash, serverseitig nachvollzogen');
  await b.goto(url);
  await b.locator('.arena-card').first().waitFor();
  await b.locator('#nickname').fill('Browser-B');
  await b.locator('#play').click();
  await b.waitForFunction(() => document.body.dataset.phase === 'playing');
  await a.waitForFunction(() => document.querySelector('#player-count').textContent.includes('2 Spieler'));
  await a.screenshot({ path: new URL('game-desktop.png', out).pathname });
  console.log('PASS: Zwei Browser-Spieler in derselben Arena sichtbar');
  await a.locator('#add-bots').click();
  await a.waitForFunction(() => document.querySelector('#player-count').textContent.includes('53 Bots'));
  await a.locator('#remove-bots').click();
  await a.waitForFunction(() => document.querySelector('#player-count').textContent.includes('0 Bots'));
  console.log('PASS: Bot-Buttons erzeugen 50 zusätzliche Bots und entfernen sie');
  // Reproduzierbare Tod-Fixture; kein manuell erspieltes Ergebnis.
  const me = player(); me.protectedUntil = 0;
  const enemy = addPlayer(servers[0].world, 'fixture-enemy', 'Test-Gegner', 2, true);
  enemy.protectedUntil = 0; enemy.cells[0].mass = 1500;
  for (const cell of me.cells) { cell.x = enemy.cells[0].x; cell.y = enemy.cells[0].y; }
  await a.waitForFunction(() => document.body.dataset.phase === 'dead');
  await a.locator('#respawn').click();
  await a.waitForFunction(() => document.body.dataset.phase === 'playing');
  console.log('PASS: Kollisions-Fixture löst Todesanzeige aus; Neustart funktioniert');
  servers[0].drain();
  setTimeout(() => servers[0].close(), 1200);
  await a.waitForFunction(() => document.querySelector('#instance-label').textContent.includes('local-b'), { timeout: 15000 });
  await a.waitForFunction(() => document.body.dataset.phase === 'playing');
  console.log('PASS: Schliessende Arena wechselt automatisch auf eine andere Arena');
  await a.locator('#leave').click();
  await a.locator('#back-lobby').click();
  await a.locator('#lobby').waitFor({ state: 'visible' });
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const phone = await mobile.newPage();
  phone.on('pageerror', error => errors.push(error.message));
  await phone.goto(url);
  await phone.locator('.arena-card').nth(1).waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Kein horizontaler Overflow auf Handy');
  await phone.screenshot({ path: new URL('lobby-mobile.png', out).pathname, fullPage: true });
  await phone.locator('#nickname').fill('Touch-Spieler');
  await phone.locator('.arena-card').nth(1).click();
  await phone.locator('#play').click();
  await phone.waitForFunction(() => document.body.dataset.phase === 'playing');
  const touchPlayer = () => [...servers[1].world.players.values()].find(p => p.name === 'Touch-Spieler');
  touchPlayer().protectedUntil = 1000;
  const touchX = touchPlayer().cells[0].x;
  const cdp = await mobile.newCDPSession(phone);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 330, y: 420 }] });
  await phone.waitForTimeout(500);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.ok(touchPlayer().cells[0].x > touchX + 15, 'Touch muss serverseitige Bewegung auslösen');
  await phone.locator('#touch-split').tap();
  await phone.waitForFunction(() => document.querySelector('#cell-count').textContent.includes('2'));
  await phone.locator('#touch-dash').tap();
  await phone.waitForFunction(() => document.querySelector('#dash-status').textContent.includes('Dash in'));
  assert.ok(Number.isFinite(touchPlayer().dashAt));
  assert.equal(await phone.locator('#touch-dash').isDisabled(), true);
  await phone.screenshot({ path: new URL('game-mobile.png', out).pathname });
  assert.deepEqual(errors, [], 'Keine JavaScript-Laufzeitfehler');
  console.log('PASS: 390px-Handy, Touch-Bewegung und Teilung; keine JavaScript-Fehler');
  console.log('Screenshots:', out.pathname);
} finally {
  await browser?.close();
  for (const server of servers.reverse()) await server.close();
}
