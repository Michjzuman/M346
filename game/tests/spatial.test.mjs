import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialGrid } from '../public/spatial-grid.mjs';
import { createWorld, addPlayer, resolveInteractions } from '../public/simulation.mjs';
import { referenceInteractions } from './helpers/reference-interactions.mjs';

function compare(world, dt = 1 / 30) {
  const reference = { ...world, players: structuredClone(world.players), food: structuredClone(world.food) };
  referenceInteractions(reference, dt); resolveInteractions(world, dt);
  assert.deepEqual(world.players, reference.players, 'Zellmasse, Fressreihenfolge, Tode und Power-ups müssen identisch sein');
  assert.deepEqual([...world.food.keys()], [...reference.food.keys()]);
  for (const [id, item] of world.food) {
    const expected = reference.food.get(id);
    assert.ok(Math.abs(item.x - expected.x) < 1e-9 && Math.abs(item.y - expected.y) < 1e-9);
    assert.equal(item.vx, expected.vx); assert.equal(item.vy, expected.vy);
  }
}
const makeWorld = () => createWorld({ size: 1200, foodCount: 0, botCount: 0, magnetBotCount: 0, seed: 42 });
function cell(world, player, x, y, mass) {
  const value = { id: ++world.serial, x, y, mass, vx: 0, vy: 0, mergeAt: Infinity };
  player.cells.push(value); return value;
}
function player(world, id) {
  const p = addPlayer(world, id, id); p.cells = []; p.protectedUntil = 0; return p;
}
function food(world, x, y, mass = 2) {
  const item = { id: ++world.serial, x, y, mass, vx: 0, vy: 0, color: 0 };
  world.food.set(item.id, item); return item;
}

test('Räumliche Suche über Bucket-Grenzen, negative Koordinaten und grosse Radien hat keine Duplikate', () => {
  const grid = new SpatialGrid();
  const values = [{ x: -1, y: 0 }, { x: 127, y: 127 }, { x: 128, y: 128 }, { x: 900, y: 900 }];
  values.forEach(value => grid.insert(value));
  assert.deepEqual(new Set(grid.query(128, 128, 2)), new Set([values[1], values[2]]));
  assert.deepEqual(new Set(grid.query(0, 0, 1500)), new Set(values));
  const scratch = [null]; grid.query(-1, 0, 0, scratch);
  assert.deepEqual(scratch, [values[0]]);
});

test('Räumliche Vorauswahl liefert in 200 Zufallswelten dieselben Ergebnisse wie All-Pairs', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const world = makeWorld(); world.time = 5;
    let state = seed;
    const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 8; i++) {
      const p = player(world, String(i));
      if (i === 7) { p.bot = true; p.botKind = 'magnet'; }
      if (i % 3 === 0) p.magnetUntil = 30;
      if (i === seed % 8) p.protectedUntil = 10;
      for (let j = 0; j < 8; j++) cell(world, p, 50 + random() * 900, 50 + random() * 900, [16, 20, 40, 64, 100, 300, 1024][Math.floor(random() * 7)]);
    }
    for (let j = 0; j < 120; j++) {
      const item = food(world, 20 + random() * 960, 20 + random() * 960, 2 + Math.floor(random() * 5));
      item.vx = random() * 100 - 50; item.vy = random() * 100 - 50;
      if (j % 5 === 0) { item.owner = String(j % 8); item.unlockAt = 6; }
      if (j % 13 === 0) item.expiresAt = 4;
    }
    compare(world);
  }
});

test('Wachstum nach Nahrung überschreitet Bucket-Grenzen noch im selben Tick', () => {
  const world = makeWorld(), p = player(world, 'a');
  cell(world, p, 100, 100, 16);
  food(world, 100, 100, 1000); food(world, 220, 100);
  compare(world);
  assert.equal(world.food.size, 0);
  assert.equal(p.cells[0].mass, 1018);
});

test('Nach dem Fressen wächst die Suchreichweite und findet spätere Gegnerzellen', () => {
  const world = makeWorld(), a = player(world, 'a'), b = player(world, 'b');
  cell(world, a, 100, 100, 1024);
  cell(world, b, 100, 100, 800);
  cell(world, b, 245, 100, 16); // Vor Wachstum ausserhalb des bisherigen maximalen Radius 128.
  compare(world);
  assert.equal(b.cells.length, 0);
  assert.equal(a.cells[0].mass, 1840);
});

test('Wachstum prüft bereits übersprungene frühere Zellen nicht rückwirkend erneut', () => {
  const world = makeWorld(), a = player(world, 'a'), b = player(world, 'b');
  cell(world, a, 100, 100, 1024);
  cell(world, b, 245, 100, 16);
  cell(world, b, 100, 100, 800);
  compare(world);
  assert.equal(b.cells.length, 1, 'Die frühere Zelle bleibt wie bei All-Pairs bis zum nächsten Tick übrig');
  compare(world); assert.equal(b.cells.length, 0);
});

test('Nahrung und gleich weit entfernte Magnete behalten ihre bisherige Priorität', () => {
  const world = makeWorld(), a = player(world, 'a'), b = player(world, 'b');
  a.protectedUntil = b.protectedUntil = 10;
  a.magnetUntil = b.magnetUntil = 30;
  cell(world, a, 200, 200, 64); cell(world, b, 400, 200, 64);
  const item = food(world, 300, 200);
  compare(world); assert.ok(item.x > 300, 'Bei Magnet-Gleichstand gewinnt die spätere Zelle');
  a.cells[0].x = b.cells[0].x = 300;
  food(world, 300, 200);
  const before = a.cells[0].mass;
  compare(world); assert.ok(a.cells[0].mass > before, 'Beim Fressen gewinnt die frühere Zelle');
});
