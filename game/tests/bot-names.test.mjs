import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step } from '../server/engine.mjs';

const bots = world => [...world.players.values()].filter(p => p.bot && p.botKind !== 'magnet');
const names = world => bots(world).map(p => p.name);

test('Jede Arena startet mit anderen Gegnern', () => {
  const lineups = new Set();
  for (let seed = 1; seed <= 50; seed++) lineups.add(names(createWorld({ foodCount: 0, botCount: 6, seed })).join());
  assert.equal(lineups.size, 50);
});

test('Auch 200 Bots haben eindeutige, ungekürzte Namen', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const list = names(createWorld({ foodCount: 0, botCount: 200, seed }));
    assert.equal(new Set(list.map(n => n.toLowerCase())).size, 200);
    assert.ok(list.every(n => n.length > 0 && n.length <= 18), list.find(n => n.length > 18));
  }
});

test('Gefressene Bots kommen mit neuem Namen zurück, der Magnet-Bot bleibt Magnet', () => {
  const world = createWorld({ foodCount: 0, botCount: 1, magnetBotCount: 1, seed: 42 });
  const before = names(world)[0];
  for (const player of world.players.values()) { player.cells = []; player.respawnAt = 0; }
  step(world, 1 / 30);
  assert.equal(bots(world)[0].cells.length, 1);
  assert.notEqual(names(world)[0], before);
  assert.equal(world.players.get('magnet-bot-0').name, 'Magnet');
});
