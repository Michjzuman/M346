import test from 'node:test';
import assert from 'node:assert/strict';

const engine = await import('../server/engine.mjs').catch(() => ({}));
const makeWorld = (options = {}) => {
  assert.equal(typeof engine.createWorld, 'function', 'Die Arena-Spielsimulation fehlt noch');
  return engine.createWorld({ foodCount: 0, botCount: 0, magnetBotCount: 0, seed: 42, ...options });
};
const totalMass = player => player.cells.reduce((sum, cell) => sum + cell.mass, 0);
const advance = (world, seconds) => {
  for (let i = 0; i < Math.round(seconds * 30); i++) engine.step(world, 1 / 30);
};

test('Ein Spieler startet innerhalb der Arena und hat Schutz', () => {
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', 'Micha');
  assert.equal(player.name, 'Micha');
  assert.equal(player.cells.length, 1);
  assert.equal(totalMass(player), 64);
  assert.ok(player.protectedUntil > world.time);
  assert.ok(player.cells[0].x > 0 && player.cells[0].x < world.size);
});

test('Verschiedene Arenas teilen keine Spieler und keine Nahrung', () => {
  const a = makeWorld({ foodCount: 20 });
  const b = makeWorld({ foodCount: 20 });
  engine.addPlayer(a, 'a', 'A');
  a.food.clear();
  assert.equal(b.players.size, 0);
  assert.equal(b.food.size, 20);
});

test('Nahrung wird serverseitig gegessen und wächst nach', () => {
  const world = makeWorld({ foodCount: 1 });
  const player = engine.addPlayer(world, 'a', 'A');
  const food = [...world.food.values()][0];
  Object.assign(food, { x: player.cells[0].x, y: player.cells[0].y });
  engine.step(world, 1 / 30);
  assert.ok(totalMass(player) > 64);
  assert.equal(world.food.size, 1);
});

test('Bewegung wird begrenzt und ungültige Eingaben werden ignoriert', () => {
  const world = makeWorld({ size: 1000 });
  const player = engine.addPlayer(world, 'a', 'A');
  const x = player.cells[0].x;
  engine.setInput(world, 'a', { x: 100000, y: 0 });
  advance(world, 0.5);
  assert.ok(player.cells[0].x > x);
  assert.ok(player.cells[0].x - x < 150);
  engine.setInput(world, 'a', { x: NaN, y: Infinity });
  advance(world, 8);
  assert.ok(Number.isFinite(player.cells[0].x));
  assert.ok(player.cells[0].x + engine.radius(player.cells[0].mass) <= world.size + 0.01);
});

test('Teilung erhält Masse und Cooldown; Mindestmasse statt fester Grenze erlaubt mehr als 8 Zellen', () => {
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', 'A');
  engine.setInput(world, 'a', { x: 1, y: 0 });
  player.cells[0].mass = 512;
  assert.equal(engine.splitPlayer(world, 'a'), true);
  assert.equal(player.cells.length, 2);
  assert.equal(totalMass(player), 512);
  assert.equal(engine.splitPlayer(world, 'a'), false);
  for (let i = 0; i < 12; i++) {
    world.time += 1;
    engine.splitPlayer(world, 'a');
  }
  assert.equal(player.cells.length, 32);
  assert.ok(player.cells.every(cell => cell.mass === engine.MIN_CELL_MASS));
  assert.equal(totalMass(player), 512);
  assert.equal(engine.splitPlayer(world, 'a'), false);
  assert.equal(engine.snapshot(world).players[0].canSplit, false);
});

test('Ab exakt 32 Masse entstehen zwei Mindestzellen; kleinere Zellen können nicht geteilt werden', () => {
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', 'A');
  player.cells[0].mass = 31.999;
  assert.equal(engine.splitPlayer(world, 'a'), false);
  assert.equal(player.cells.length, 1);
  assert.equal(engine.snapshot(world).players[0].canSplit, false);
  player.cells[0].mass = 32;
  assert.equal(engine.snapshot(world).players[0].canSplit, true);
  assert.equal(engine.splitPlayer(world, 'a'), true);
  assert.deepEqual(player.cells.map(cell => cell.mass), [16, 16]);
  world.time += 1;
  assert.equal(engine.splitPlayer(world, 'a'), false);
  assert.equal(totalMass(player), 32);
});

test('Startmasse lässt sich zweimal bis auf vier Mindestzellen teilen, aber nicht unbegrenzt', () => {
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', 'A');
  assert.equal(engine.splitPlayer(world, 'a'), true);
  assert.equal(engine.snapshot(world).players[0].canSplit, false, 'Cooldown wird auch im Client-Zustand beachtet');
  world.time += 1;
  assert.equal(engine.snapshot(world).players[0].canSplit, true);
  assert.equal(engine.splitPlayer(world, 'a'), true);
  assert.deepEqual(player.cells.map(cell => cell.mass), [16, 16, 16, 16]);
  world.time += 1;
  assert.equal(engine.splitPlayer(world, 'a'), false);
  assert.equal(engine.snapshot(world).players[0].canDash, false, 'Dash darf Mindestmasse nicht unterschreiten');
});

test('Gemischte Zellgrössen werden einzeln geprüft und pro Aktion nur einmal halbiert', () => {
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', 'A');
  const first = player.cells[0];
  player.cells = [16, 31, 32, 96].map(mass => ({ ...first, id: ++world.serial, mass }));
  const before = totalMass(player);
  assert.equal(engine.splitPlayer(world, 'a'), true);
  assert.deepEqual(player.cells.map(cell => cell.mass), [16, 31, 16, 48, 16, 48]);
  assert.equal(totalMass(player), before);
  assert.equal(new Set(player.cells.map(cell => cell.id)).size, player.cells.length);
  assert.equal(engine.splitPlayer(world, 'a'), false);
});

test('Auch ungerade und gebrochene Masse bleibt erhalten, ohne Zellen unter Mindestgrösse', () => {
  for (const mass of [32, 33, 63.5, 100, 128, 512, 1000]) {
    const world = makeWorld();
    const player = engine.addPlayer(world, 'a', 'A');
    player.cells[0].mass = mass;
    for (let i = 0; i < 12; i++) { world.time += 1; engine.splitPlayer(world, 'a'); }
    assert.equal(totalMass(player), mass);
    assert.ok(player.cells.every(cell => cell.mass >= engine.MIN_CELL_MASS && cell.mass < engine.MIN_CELL_MASS * 2));
    assert.ok(player.cells.length <= Math.floor(mass / engine.MIN_CELL_MASS));
    assert.equal(engine.splitPlayer(world, 'a'), false);
  }
});

test('Geteilte Zellen verschmelzen erst nach der Wartezeit', () => {
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', 'A');
  engine.splitPlayer(world, 'a');
  advance(world, 2);
  assert.equal(player.cells.length, 2);
  advance(world, 18);
  assert.equal(player.cells.length, 1);
  assert.ok(Math.abs(totalMass(player) - 64) < 0.01);
});

test('Deutlich grössere Zelle frisst kleinere und meldet den Tod', () => {
  const world = makeWorld();
  const large = engine.addPlayer(world, 'a', 'Gross');
  const small = engine.addPlayer(world, 'b', 'Klein');
  world.time = 4;
  large.cells[0].mass = 180;
  Object.assign(small.cells[0], { x: large.cells[0].x, y: large.cells[0].y });
  engine.step(world, 1 / 30);
  assert.equal(small.cells.length, 0);
  assert.equal(small.killedBy, 'Gross');
  assert.ok(totalMass(large) > 240);
  assert.equal(large.kills, 1);
});

test('Gleich grosse Spieler fressen sich nicht; Startschutz verhindert Fressen', () => {
  const world = makeWorld();
  const a = engine.addPlayer(world, 'a', 'A');
  const b = engine.addPlayer(world, 'b', 'B');
  Object.assign(b.cells[0], { x: a.cells[0].x, y: a.cells[0].y });
  a.cells[0].mass = 300;
  engine.step(world, 1 / 30);
  assert.equal(b.cells.length, 1);
  a.cells[0].mass = 64;
  world.time = 4;
  engine.step(world, 1 / 30);
  assert.equal(a.cells.length, 1);
  assert.equal(b.cells.length, 1);
});

test('Masse abgeben kostet Masse, ist begrenzt und erzeugt Nahrung', () => {
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', 'A');
  assert.equal(engine.ejectMass(world, 'a'), true);
  assert.equal(totalMass(player), 56);
  assert.equal(world.food.size, 1);
  assert.equal(engine.ejectMass(world, 'a'), false);
  advance(world, 0.3);
  assert.equal(engine.ejectMass(world, 'a'), true);
});

test('Snapshots enthalten Bots getrennt von echten Spielern und eine Rangliste', () => {
  const world = makeWorld({ botCount: 4 });
  const player = engine.addPlayer(world, 'a', 'Micha');
  player.cells[0].mass = 500;
  const state = engine.snapshot(world);
  assert.equal(state.type, 'state');
  assert.equal(state.humans, 1);
  assert.equal(state.bots, 4);
  assert.equal(state.leaderboard[0].id, 'a');
  assert.ok(state.players.some(p => p.bot));
  assert.doesNotThrow(() => JSON.stringify(state));
});

test('Namen werden begrenzt, Spieler entfernt und tote Spieler können neu starten', () => {
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', '  \u0000Micha\n' + 'x'.repeat(100));
  assert.ok(player.name.length <= 18);
  assert.ok(!/[\u0000\n]/.test(player.name));
  player.cells = [];
  engine.addPlayer(world, 'a', 'Neu');
  assert.equal(world.players.get('a').cells.length, 1);
  engine.removePlayer(world, 'a');
  assert.equal(world.players.has('a'), false);
});

test('Dash kostet exakt fünf Prozent der gesamten aktuellen Masse und hat drei Sekunden Cooldown', () => {
  assert.equal(typeof engine.dashPlayer, 'function', 'Dash fehlt');
  const world = makeWorld();
  const player = engine.addPlayer(world, 'a', 'A');
  engine.setInput(world, 'a', { x: 1, y: 0 });
  engine.splitPlayer(world, 'a');
  const before = totalMass(player);
  assert.equal(engine.dashPlayer(world, 'a'), true);
  assert.ok(Math.abs(totalMass(player) - before * 0.95) < 1e-8);
  assert.ok(player.cells.every(cell => cell.vx > 800));
  const after = totalMass(player);
  assert.equal(engine.dashPlayer(world, 'a'), false);
  assert.equal(totalMass(player), after);
  world.time += 3;
  assert.equal(engine.dashPlayer(world, 'a'), true);
});

test('Dash ist schneller als normale Bewegung, bleibt begrenzt und ist im Snapshot sichtbar', () => {
  assert.equal(typeof engine.dashPlayer, 'function', 'Dash fehlt');
  const a = makeWorld(), b = makeWorld();
  const fast = engine.addPlayer(a, 'a', 'A'), normal = engine.addPlayer(b, 'a', 'A');
  Object.assign(fast.cells[0], { x: 1000, y: 1000 });
  Object.assign(normal.cells[0], { x: 1000, y: 1000 });
  engine.setInput(a, 'a', { x: 1, y: 0 }); engine.setInput(b, 'a', { x: 1, y: 0 });
  engine.dashPlayer(a, 'a');
  assert.ok(engine.snapshot(a).players[0].dashing);
  assert.equal(engine.snapshot(a).players[0].dashReadyIn, 3);
  advance(a, 0.3); advance(b, 0.3);
  assert.ok(fast.cells[0].x - 1000 > (normal.cells[0].x - 1000) * 2);
  advance(a, 30);
  assert.ok(fast.cells[0].x + engine.radius(fast.cells[0].mass) <= a.size + 0.01);
  assert.equal(engine.snapshot(a).players[0].dashReadyIn, 0);
});

test('Dash lehnt tote, fehlende und zu kleine Spieler ohne Kosten ab', () => {
  assert.equal(typeof engine.dashPlayer, 'function', 'Dash fehlt');
  const world = makeWorld();
  assert.equal(engine.dashPlayer(world, 'missing'), false);
  const player = engine.addPlayer(world, 'a', 'A');
  player.cells[0].mass = 16;
  assert.equal(engine.dashPlayer(world, 'a'), false);
  assert.equal(player.cells[0].mass, 16);
  player.cells = [];
  assert.equal(engine.dashPlayer(world, 'a'), false);
});

