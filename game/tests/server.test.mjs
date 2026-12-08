import test from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';

const serverModule = await import('../server/app.mjs').catch(() => ({}));
const start = async (t, options = {}) => {
  assert.equal(typeof serverModule.createGameServer, 'function', 'Der HTTP-/Socket.IO-Spielserver fehlt noch');
  const game = await serverModule.createGameServer({ metadata: { instanceId: 'local-test', availabilityZone: 'local' }, foodCount: 40, botCount: 0, magnetBotCount: 0, demoControls: true, ...options });
  await game.listen(0, '127.0.0.1');
  t.after(() => game.close());
  return { ...game, url: `http://127.0.0.1:${game.http.address().port}` };
};
function waitFor(socket, event, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(event, listener); reject(new Error(`Timeout: ${event}`)); }, 4000);
    function listener(value) { if (predicate(value)) { clearTimeout(timer); socket.off(event, listener); resolve(value); } }
    socket.on(event, listener);
  });
}
const open = (t, url, namespace = '/') => {
  const socket = connect(url + (namespace === '/' ? '' : namespace), { transports: ['websocket'], forceNew: true, reconnection: false });
  t.after(() => socket.disconnect());
  return socket;
};

test('Health, stats, index und Socket.IO-Client sind tatsächlich abrufbar', async t => {
  const server = await start(t);
  assert.deepEqual(await (await fetch(server.url + '/health')).json(), { status: 'ok' });
  const stats = await (await fetch(server.url + '/api/stats')).json();
  assert.equal(stats.instanceId, 'local-test');
  assert.equal(stats.players, 0);
  assert.equal(stats.bots, 0);
  assert.ok((await (await fetch(server.url)).text()).includes('<canvas'));
  assert.equal((await fetch(server.url + '/socket.io/socket.io.js')).status, 200);
  const highscores = await (await fetch(server.url + '/api/highscores')).json();
  assert.equal(highscores.enabled, false);
});

test('Zwei echte WebSocket-Clients sehen denselben autoritativen Spielzustand', async t => {
  const server = await start(t);
  const a = open(t, server.url), b = open(t, server.url);
  await Promise.all([waitFor(a, 'connect'), waitFor(b, 'connect')]);
  const welcomed = waitFor(a, 'welcome');
  a.emit('join', { name: 'Micha', color: 0 });
  b.emit('join', { name: 'Til', color: 1 });
  const { id } = await welcomed;
  const state = await waitFor(a, 'state', s => s.humans === 2);
  assert.equal(a.io.engine.transport.name, 'websocket');
  assert.ok(state.players.some(p => p.name === 'Til'));
  const x = state.players.find(p => p.id === id).cells[0].x;
  a.emit('input', { x: 1, y: 0, mass: 999999, position: { x: 0, y: 0 } });
  const moved = await waitFor(a, 'state', s => s.players.find(p => p.id === id)?.cells[0]?.x > x + 20);
  assert.ok(moved.players.find(p => p.id === id).mass < 1000);
  a.emit('split');
  const split = await waitFor(b, 'state', s => s.players.find(p => p.id === id)?.cells.length === 2);
  assert.equal(split.players.find(p => p.id === id).cells.length, 2);
  b.disconnect();
  await waitFor(a, 'state', s => s.humans === 1);
});

test('Teilung über das Gateway erlaubt mehr als acht Zellen und erzwingt die Mindestmasse', async t => {
  const arena = await start(t, { mode: 'arena', foodCount: 0 });
  const web = await start(t, { mode: 'web', arenas: [{ id: 'split', name: 'Teilen', endpoint: arena.url }] });
  const client = open(t, web.url, '/arena/split');
  await waitFor(client, 'connect');
  const welcomed = waitFor(client, 'welcome'); client.emit('join', { name: 'Split-Test' });
  const { id } = await welcomed;
  const player = arena.world.players.get(id);
  player.cells[0].mass = 600; // Künstliche Masse-Fixture, nicht regulär erspielt.
  for (const count of [2, 4, 8, 16, 32]) {
    arena.world.time += 1; // Cooldown ohne echte Wartezeit verstreichen lassen.
    client.emit('split');
    const state = await waitFor(client, 'state', s => s.players.find(p => p.id === id)?.cells.length === count);
    assert.ok(state.players.find(p => p.id === id).cells.every(cell => cell.mass >= 16));
  }
  arena.world.time += 1;
  client.emit('split', { minMass: 0, mass: 999999 });
  const stopped = await waitFor(client, 'state');
  const me = stopped.players.find(p => p.id === id);
  assert.equal(me.cells.length, 32);
  assert.equal(me.canSplit, false);
  assert.ok(player.cells.every(cell => cell.mass >= 16 && cell.mass < 32));
});

test('Gemeinsames Mausziel läuft über das Gateway; Teilzellen bewegen sich individuell', async t => {
  const arena = await start(t, { mode: 'arena', foodCount: 0 });
  const web = await start(t, { mode: 'web', arenas: [{ id: 'target', name: 'Ziel', endpoint: arena.url }] });
  const client = open(t, web.url, '/arena/target');
  await waitFor(client, 'connect');
  const welcomed = waitFor(client, 'welcome'); client.emit('join', { name: 'Mausziel' });
  const { id } = await welcomed;
  const player = arena.world.players.get(id);
  player.cells = [36, 144].map((mass, i) => ({ id: ++arena.world.serial, x: 800 + i * 600, y: 900, mass, vx: 0, vy: 0, mergeAt: Infinity }));
  client.emit('input', { target: { x: 1100, y: 1300 }, speed: 99999, mass: 99999 });
  const moved = await waitFor(client, 'state', s => s.players.find(p => p.id === id)?.cells[0]?.y > 920);
  const [small, large] = moved.players.find(p => p.id === id).cells;
  assert.ok(small.x > 800 && large.x < 1400);
  assert.ok(small.mass === 36 && large.mass === 144);
  assert.ok(Math.hypot(small.x - 800, small.y - 900) > Math.hypot(large.x - 1400, large.y - 900) * 1.15);
  client.emit('input', { x: 0, y: 0 });
  await waitFor(client, 'state');
  assert.equal(player.input.target, undefined);
});

test('Dash läuft über das Gateway serverseitig mit Massekosten und Cooldown', async t => {
  const arena = await start(t, { mode: 'arena', foodCount: 0, arenaId: 'dash' });
  const web = await start(t, { mode: 'web', arenas: [{ id: 'dash', name: 'Dash', endpoint: arena.url }] });
  const client = open(t, web.url, '/arena/dash');
  await waitFor(client, 'connect');
  const welcomed = waitFor(client, 'welcome'); client.emit('join', { name: 'Dash-Test' });
  const { id } = await welcomed;
  client.emit('input', { x: 1, y: 0 }); client.emit('dash', { cost: 0, mass: 99999 });
  const state = await waitFor(client, 'state', s => s.players.find(p => p.id === id)?.dashReadyIn > 2);
  assert.equal(state.players.find(p => p.id === id).mass, Math.round(64 * 0.95));
  const mass = arena.world.players.get(id).cells[0].mass;
  client.emit('dash');
  await waitFor(client, 'state');
  assert.equal(arena.world.players.get(id).cells[0].mass, mass);
});

test('Magnet-Power-up wird serverseitig vergeben und über das Gateway synchronisiert', async t => {
  const arena = await start(t, { mode: 'arena', foodCount: 0, magnetBotCount: 1 });
  const web = await start(t, { mode: 'web', arenas: [{ id: 'magnet', name: 'Magnet', endpoint: arena.url }] });
  const client = open(t, web.url, '/arena/magnet');
  await waitFor(client, 'connect');
  const welcomed = waitFor(client, 'welcome');
  client.emit('join', { name: 'Magnet-Test', magnetUntil: 99999 });
  const { id } = await welcomed;
  const initial = await waitFor(client, 'state', s => s.players.some(p => p.id === id));
  assert.equal(initial.players.find(p => p.id === id).magnetRemaining, 0, 'Client kann keinen Magnet setzen');
  assert.equal(initial.players.filter(p => p.botKind === 'magnet').length, 1);
  const player = arena.world.players.get(id), bot = [...arena.world.players.values()].find(p => p.botKind === 'magnet');
  player.protectedUntil = bot.protectedUntil = 0;
  bot.thinkAt = Infinity; bot.input = { x: 0, y: 0 };
  Object.assign(bot.cells[0], { x: player.cells[0].x, y: player.cells[0].y });
  const active = await waitFor(client, 'state', s => s.players.find(p => p.id === id)?.magnetRemaining > 29);
  assert.ok(active.players.find(p => p.id === id).magnetRemaining <= 30);
  assert.equal(bot.cells.length, 0);
  arena.world.time = player.magnetUntil;
  await waitFor(client, 'state', s => s.players.find(p => p.id === id)?.magnetRemaining === 0);
});

test('Bot-API validiert die Anzahl, erzeugt Bots und entfernt sie wieder', async t => {
  const server = await start(t);
  assert.equal((await fetch(server.url + '/api/bots?count=-1', { method: 'POST' })).status, 400);
  assert.equal((await fetch(server.url + '/api/bots?count=99999', { method: 'POST' })).status, 400);
  const added = await (await fetch(server.url + '/api/bots?count=50', { method: 'POST' })).json();
  assert.equal(added.bots, 50);
  assert.equal((await (await fetch(server.url + '/api/stats')).json()).players, 0);
  const removed = await (await fetch(server.url + '/api/bots', { method: 'DELETE' })).json();
  assert.equal(removed.bots, 0);
});

test('Demo-Steuerung kann deaktiviert werden', async t => {
  const server = await start(t, { demoControls: false });
  assert.equal((await fetch(server.url + '/api/bots?count=50', { method: 'POST' })).status, 403);
});

test('Gateway listet getrennte Arenas und vermittelt nur in die ausgewählte Arena', async t => {
  const a = await start(t, { mode: 'arena', arenaId: 'a', metadata: { instanceId: 'local-a', availabilityZone: 'local' } });
  const b = await start(t, { mode: 'arena', arenaId: 'b', metadata: { instanceId: 'local-b', availabilityZone: 'local' } });
  const web = await start(t, { mode: 'web', arenas: [{ id: 'a', name: 'Arena 01', endpoint: a.url }, { id: 'b', name: 'Arena 02', endpoint: b.url }] });
  const listing = await (await fetch(web.url + '/api/arenas')).json();
  assert.equal(listing.arenas.length, 2);
  assert.ok(listing.arenas.every(arena => arena.online));
  assert.ok(!JSON.stringify(listing).includes(a.url), 'Interne Adressen gehören nicht in den Browser');
  const client = open(t, web.url, '/arena/a');
  await waitFor(client, 'connect');
  const welcome = waitFor(client, 'welcome');
  client.emit('join', { name: 'Gateway-Spieler' });
  assert.equal((await welcome).arena.instanceId, 'local-a');
  assert.equal((await (await fetch(b.url + '/api/stats')).json()).players, 0);
  assert.equal((await (await fetch(a.url + '/api/stats')).json()).players, 1);
  await fetch(web.url + '/api/arenas/b/bots?count=3', { method: 'POST' });
  assert.equal((await (await fetch(b.url + '/api/stats')).json()).bots, 3);
  assert.equal((await (await fetch(a.url + '/api/stats')).json()).bots, 0);
});

test('Offline-Arenas bleiben als offline sichtbar statt die ganze Liste zu blockieren', async t => {
  const web = await start(t, { mode: 'web', arenas: [{ id: 'offline', name: 'Offline', endpoint: 'http://127.0.0.1:1' }] });
  const listing = await (await fetch(web.url + '/api/arenas')).json();
  assert.equal(listing.arenas[0].online, false);
});

test('Unzulässiger WebSocket-Origin wird vor dem Verbindungsaufbau abgewiesen', async t => {
  const server = await start(t);
  const client = connect(server.url, { transports: ['websocket'], reconnection: false, extraHeaders: { Origin: 'https://fremde-seite.example' } });
  t.after(() => client.disconnect());
  const error = await waitFor(client, 'connect_error');
  assert.ok(error);
});

test('Draining sendet die Wechselmeldung, wird ungesund und trennt danach die Spieler', async t => {
  const server = await start(t);
  const client = open(t, server.url);
  await waitFor(client, 'connect');
  client.emit('join', { name: 'Test' });
  await waitFor(client, 'welcome');
  const notice = waitFor(client, 'shutdown');
  server.drain();
  assert.ok((await notice).message.includes('Arena schliesst'));
  assert.equal((await fetch(server.url + '/health')).status, 503);
  assert.equal((await (await fetch(server.url + '/api/stats')).json()).draining, true);
});
