// Echte Browser, echte HTTP-/WebSocket-Verbindungen. Kollisions-/Tod-Fixture ist ausdrücklich kein echter Spielrekord.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createGameServer } from '../server/app.mjs';
import { addPlayer, radius, MAGNET_RANGE } from '../server/engine.mjs';

// Künstliche Power-up-Fixture: feste Positionen, keine regulär erspielten Punkte.
function prepareMagnet(arena, player) {
  player.cells = [player.cells[0]];
  Object.assign(player.cells[0], { x: 1000, y: 1000, mass: 100, vx: 0, vy: 0 });
  player.protectedUntil = 0; player.dashUntil = 0;
  const bot = addPlayer(arena.world, 'fixture-magnet-' + player.id, 'Magnet', 1, true, 'magnet');
  bot.protectedUntil = 0; bot.thinkAt = Infinity;
  Object.assign(bot.cells[0], { x: 1140, y: 1000 });
  return bot;
}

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
  await a.waitForFunction(() => document.querySelector('#player-count').textContent.includes('54 Bots'));
  await a.locator('#remove-bots').click();
  await a.waitForFunction(() => document.querySelector('#player-count').textContent.includes('0 Bots'));
  console.log('PASS: Bot-Buttons erzeugen 50 zusätzliche Bots und entfernen sie');
  // Reproduzierbare Mindestmassen-Fixture ohne nachwachsende Nahrung.
  await a.keyboard.press('Escape');
  const savedFoodCount = servers[0].world.foodCount;
  servers[0].world.foodCount = 0; servers[0].world.food.clear();
  player().cells = [player().cells[0]];
  Object.assign(player().cells[0], { mass: 64, vx: 0, vy: 0 });
  player().splitAt = -Infinity;
  await a.locator('#respawn').click();
  await a.keyboard.press('Space');
  await a.waitForFunction(() => document.querySelector('#cell-count').textContent === '2 Zellen');
  await a.waitForFunction(() => !document.querySelector('#touch-split').disabled);
  await a.keyboard.press('Space');
  await a.waitForFunction(() => document.querySelector('#cell-count').textContent === '4 Zellen');
  await a.waitForTimeout(750);
  assert.ok(player().cells.every(cell => cell.mass === 16));
  assert.equal(await a.locator('#touch-split').isDisabled(), true);
  await a.keyboard.press('Space'); await a.waitForTimeout(100);
  assert.equal(player().cells.length, 4, 'Server muss weiteres Teilen unter Mindestmasse verhindern');
  servers[0].world.foodCount = savedFoodCount;
  console.log('PASS: Teilen ab 32 bis auf Mindestmasse 16; Button und Server blockieren weiteres Teilen');
  // Ungleich grosse Teilzellen als reproduzierbare Steuerungs-Fixture, keine erspielten Punkte.
  await a.keyboard.press('Escape');
  player().cells = [36, 144].map((mass, i) => ({ id: ++servers[0].world.serial, x: 800 + i * 600, y: 900, mass, vx: 0, vy: 0, mergeAt: Infinity }));
  await a.waitForTimeout(900); // Kamera auf die neue Gruppe einpendeln lassen.
  await a.locator('#respawn').click();
  const beforeSteering = player().cells.map(cell => ({ x: cell.x, y: cell.y }));
  await a.mouse.move(720, 800);
  await a.waitForTimeout(250);
  const [small, large] = player().cells;
  assert.ok(player().input.target, 'Der Browser muss Weltziele statt einer gemeinsamen Richtung senden');
  assert.ok(small.x > beforeSteering[0].x && large.x < beforeSteering[1].x, 'Beide Teilzellen müssen individuell zur Maus laufen');
  assert.ok(small.y > beforeSteering[0].y && large.y > beforeSteering[1].y);
  assert.ok(Math.hypot(small.x - beforeSteering[0].x, small.y - beforeSteering[0].y) > Math.hypot(large.x - beforeSteering[1].x, large.y - beforeSteering[1].y) * 1.15);
  await a.screenshot({ path: new URL('individual-steering-desktop.png', out).pathname });
  await a.keyboard.press('Escape'); await a.locator('#respawn').click(); await a.waitForTimeout(150);
  assert.equal(player().input.target, undefined, 'Menü muss das Mausziel löschen');
  console.log('PASS: Individuelle Maussteuerung pro Teilzelle, grössenabhängige Geschwindigkeit und Stoppen im Menü');
  const magnetBot = prepareMagnet(servers[0], player());
  await a.waitForTimeout(700);
  await a.screenshot({ path: new URL('magnet-bot-desktop.png', out).pathname });
  Object.assign(magnetBot.cells[0], { x: player().cells[0].x, y: player().cells[0].y });
  await a.locator('#magnet-status').waitFor({ state: 'visible' });
  assert.equal(await a.locator('#magnet-time').textContent(), '30 s');
  const cell = player().cells[0];
  const pellet = { id: ++servers[0].world.serial, x: cell.x + radius(cell.mass) + MAGNET_RANGE - 20, y: cell.y, mass: 2, color: 1, vx: 0, vy: 0 };
  servers[0].world.food.set(pellet.id, pellet);
  const pelletX = pellet.x;
  await a.waitForTimeout(150);
  assert.ok(pellet.x < pelletX, 'Magnet muss Nahrung auf dem Server heranziehen');
  await a.screenshot({ path: new URL('magnet-active-desktop.png', out).pathname });
  assert.ok(await a.locator('#magnet-progress').evaluate(el => el.value > 0 && el.value <= 30));
  servers[0].world.time = player().magnetUntil;
  await a.locator('#magnet-status').waitFor({ state: 'hidden' });
  console.log('PASS: Zackiger Spezial-Bot, Magnet-Countdown, Nahrungssog und Ablauf im Desktop-Browser');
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
  await phone.waitForTimeout(100);
  assert.equal(touchPlayer().input.target, undefined, 'Loslassen muss das Touch-Ziel löschen');
  const stoppedX = touchPlayer().cells[0].x;
  await phone.waitForTimeout(150);
  assert.equal(touchPlayer().cells[0].x, stoppedX);
  await phone.locator('#touch-split').tap();
  await phone.waitForFunction(() => document.querySelector('#cell-count').textContent.includes('2'));
  await phone.locator('#touch-dash').tap();
  await phone.waitForFunction(() => document.querySelector('#dash-status').textContent.includes('Dash in'));
  assert.ok(Number.isFinite(touchPlayer().dashAt));
  assert.equal(await phone.locator('#touch-dash').isDisabled(), true);
  await phone.screenshot({ path: new URL('game-mobile.png', out).pathname });
  const mobileBot = prepareMagnet(servers[1], touchPlayer());
  Object.assign(mobileBot.cells[0], { x: touchPlayer().cells[0].x, y: touchPlayer().cells[0].y });
  await phone.locator('#magnet-status').waitFor({ state: 'visible' });
  assert.ok(await phone.locator('#magnet-status').evaluate(el => {
    const bounds = el.getBoundingClientRect(); return bounds.left >= 0 && bounds.right <= innerWidth;
  }), 'Magnet-Anzeige muss auf 390px ins Bild passen');
  await phone.waitForTimeout(700);
  await phone.screenshot({ path: new URL('magnet-active-mobile.png', out).pathname });
  servers[1].world.time = touchPlayer().magnetUntil;
  await phone.locator('#magnet-status').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, [], 'Keine JavaScript-Laufzeitfehler');
  console.log('PASS: 390px-Handy, Touch-Bewegung und Teilung; keine JavaScript-Fehler');
  console.log('Screenshots:', out.pathname);
} finally {
  await browser?.close();
  for (const server of servers.reverse()) await server.close();
}
