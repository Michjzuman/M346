import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, addPlayer, setInput, step, splitPlayer, dashPlayer, ejectMass } from '../server/engine.mjs';

function scene(masses = [36, 144]) {
  const world = createWorld({ size: 3000, foodCount: 0, botCount: 0, magnetBotCount: 0, seed: 42 });
  const player = addPlayer(world, 'a', 'Steuerung');
  player.cells = masses.map((mass, i) => ({ id: ++world.serial, x: 800 + i * 600, y: 900, mass, vx: 0, vy: 0, mergeAt: Infinity }));
  return { world, player };
}
const advance = (world, seconds) => { for (let i = 0; i < Math.round(seconds * 30); i++) step(world, 1 / 30); };

test('Jede Teilzelle folgt vom eigenen Standort demselben Mausziel; kleine Zellen sind schneller', () => {
  const { world, player } = scene();
  const [small, large] = player.cells;
  setInput(world, player.id, { target: { x: 1100, y: 1300 } });
  step(world, 1 / 30);
  assert.ok(small.x > 800 && large.x < 1400, 'Die Zellen brauchen verschiedene horizontale Richtungen');
  assert.ok(small.y > 900 && large.y > 900);
  const smallDistance = Math.hypot(small.x - 800, small.y - 900);
  const largeDistance = Math.hypot(large.x - 1400, large.y - 900);
  assert.ok(smallDistance > largeDistance * 1.2, 'Geschwindigkeit hängt von eigener Masse ab');
  assert.ok(Math.abs((small.x - 800) / (small.y - 900) - 0.75) < 1e-8);
  assert.ok(Math.abs((large.x - 1400) / (large.y - 900) + 0.75) < 1e-8);
});

test('Auch unter 36 Masse werden kleinere Zellen schneller statt gleich schnell', () => {
  const displacement = mass => {
    const { world, player } = scene([mass]);
    setInput(world, player.id, { target: { x: 1800, y: 900 } });
    step(world, 1 / 30);
    return player.cells[0].x - 800;
  };
  assert.ok(displacement(16) > displacement(32));
  assert.ok(displacement(32) > displacement(64));
  assert.ok(displacement(64) > displacement(144));
});

test('Nahe Zellen bremsen separat ab und überschreiten das Mausziel nicht', () => {
  const { world, player } = scene([64, 64]);
  const [near, far] = player.cells;
  setInput(world, player.id, { target: { x: 810, y: 900 } });
  step(world, 0.1);
  assert.ok(near.x > 800 && near.x <= 810);
  assert.ok(810 - near.x < 10);
  assert.ok(1400 - far.x > near.x - 800);
  advance(world, 1);
  assert.ok(near.x <= 810 && Math.abs(near.x - 810) < 0.01);
});

test('Eine Zelle am Ziel steht, während die andere weiter zum selben Ziel läuft', () => {
  const { world, player } = scene([64, 64]);
  setInput(world, player.id, { target: { x: 800, y: 900 } });
  step(world, 1 / 30);
  assert.equal(player.cells[0].x, 800);
  assert.ok(player.cells[1].x < 1400);
});

test('Nullrichtung stoppt Maussteuerung; Tastatur/Bots behalten normierte Richtungssteuerung', () => {
  const { world, player } = scene([64, 64]);
  setInput(world, player.id, { target: { x: 1100, y: 1300 } });
  setInput(world, player.id, { x: 0, y: 0 });
  step(world, 1 / 30);
  assert.deepEqual(player.cells.map(c => [c.x, c.y]), [[800, 900], [1400, 900]]);
  assert.equal(player.input.target, undefined);
  setInput(world, player.id, { x: 99999, y: 0 });
  step(world, 1 / 30);
  assert.ok(player.cells.every(c => c.x > 800 && c.y === 900));
  assert.ok(Math.abs((player.cells[0].x - 800) - (player.cells[1].x - 1400)) < 1e-8);
});

test('Server validiert Mausziele, begrenzt sie auf die Arena und ignoriert Client-Masse/Geschwindigkeit', () => {
  const { world, player } = scene([64]);
  setInput(world, player.id, { target: { x: 1200, y: 1000 }, speed: 99999, mass: 99999 });
  const valid = structuredClone(player.input);
  for (const input of [null, {}, { target: null }, { target: {} }, { target: { x: NaN, y: 0 } }, { target: { x: 0, y: Infinity } }, { target: { x: '100', y: 0 } }]) {
    setInput(world, player.id, input);
    assert.deepEqual(player.input, valid);
  }
  const target = { x: Number.MAX_VALUE, y: -Number.MAX_VALUE };
  setInput(world, player.id, { target });
  target.x = NaN;
  assert.deepEqual(player.input, { target: { x: world.size, y: 0 } }, 'Ziel wird validiert und kopiert');
  step(world, 1 / 30);
  assert.equal(player.cells[0].mass, 64);
  assert.ok(Math.hypot(player.cells[0].x - 800, player.cells[0].y - 900) < 10);
});

for (const [name, action] of [['Teilen', splitPlayer], ['Dash', dashPlayer], ['Masse abgeben', ejectMass]]) {
  test(`${name} richtet sich pro Teilzelle zum Mausziel aus`, () => {
    const { world, player } = scene([64, 64]);
    setInput(world, player.id, { target: { x: 1100, y: 1300 } });
    assert.equal(action(world, player.id), true);
    const moving = name === 'Masse abgeben' ? [...world.food.values()] : name === 'Teilen' ? player.cells.slice(2) : player.cells;
    assert.equal(moving.length, 2);
    assert.ok(moving[0].vx > 0 && moving[1].vx < 0);
    assert.ok(moving.every(c => c.vy > 0));
  });
}

test('Am gemeinsamen Mausziel verschmelzen Zellen erst nach dem Merge-Cooldown', () => {
  const { world, player } = scene([32, 32]);
  player.cells.forEach(cell => cell.mergeAt = 2);
  setInput(world, player.id, { target: { x: 1100, y: 900 } });
  advance(world, 1.9);
  assert.equal(player.cells.length, 2);
  advance(world, 2);
  assert.equal(player.cells.length, 1);
  assert.equal(player.cells[0].mass, 64);
});
