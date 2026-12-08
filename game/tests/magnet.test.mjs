import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, addPlayer, step, snapshot, splitPlayer, ejectMass, dashPlayer, radius, MAGNET_DURATION, MAGNET_RANGE } from '../server/engine.mjs';

const makeWorld = () => createWorld({ size: 2000, foodCount: 0, botCount: 0, magnetBotCount: 0, seed: 42 });
function human(world, id = 'human', x = 800) {
  const player = addPlayer(world, id, id);
  Object.assign(player.cells[0], { x, y: 800 });
  player.protectedUntil = 0;
  return player;
}
function special(world, eater, id = 'special') {
  const bot = addPlayer(world, id, 'Magnet', 1, true, 'magnet');
  Object.assign(bot.cells[0], { x: eater.cells[0].x, y: eater.cells[0].y });
  bot.protectedUntil = 0; bot.thinkAt = Infinity;
  return bot;
}
function food(world, x, y = 800, extra = {}) {
  const item = { id: ++world.serial, x, y, mass: 2, color: 0, vx: 0, vy: 0, ...extra };
  world.food.set(item.id, item);
  return item;
}
const advance = (world, seconds) => { for (let i = 0; i < Math.round(seconds * 30); i++) step(world, 1 / 30); };

test('Eine normale Arena enthält zusätzlich einen erkennbaren Magnet-Bot', () => {
  const world = createWorld({ foodCount: 0, botCount: 2, seed: 42 });
  const state = snapshot(world);
  assert.equal(state.bots, 3);
  const bots = state.players.filter(p => p.botKind === 'magnet');
  assert.equal(bots.length, 1);
  assert.equal(bots[0].mass, 36);
  assert.equal(bots[0].best, 36);
  assert.equal(bots[0].magnetRemaining, 0);
});

test('Erst das tatsächliche Fressen des Spezial-Bots aktiviert 30 Sekunden Magnet', () => {
  const world = makeWorld(), player = human(world), bot = special(world, player);
  bot.protectedUntil = 3;
  step(world, 1 / 30);
  assert.equal(player.magnetUntil, 0, 'Startschutz bleibt gültig');
  bot.protectedUntil = 0;
  step(world, 1 / 30);
  assert.equal(bot.cells.length, 0);
  assert.equal(player.magnetUntil, world.time + MAGNET_DURATION);
  assert.equal(snapshot(world).players.find(p => p.id === player.id).magnetRemaining, 30);
});

test('Normale Gegner geben keinen Magnet; zu kleine Spieler können ihn nicht abholen', () => {
  const world = makeWorld(), player = human(world), bot = special(world, player);
  player.cells[0].mass = 36;
  step(world, 1 / 30);
  assert.equal(bot.cells.length, 1);
  assert.equal(player.magnetUntil, 0);
  world.players.delete(bot.id);
  const enemy = human(world, 'enemy'); enemy.cells[0].mass = 20;
  player.cells[0].mass = 64;
  step(world, 1 / 30);
  assert.equal(enemy.cells.length, 0);
  assert.equal(player.magnetUntil, 0);
});

test('Magnet zieht nur Nahrung im Umkreis physisch heran und sammelt sie ein', () => {
  const world = makeWorld(), player = human(world);
  special(world, player); step(world, 1 / 30);
  const cell = player.cells[0], mass = cell.mass;
  const near = food(world, cell.x + radius(cell.mass) + MAGNET_RANGE - 10);
  const far = food(world, cell.x + radius(cell.mass) + MAGNET_RANGE + 20);
  const nearX = near.x, farX = far.x;
  step(world, 1 / 30);
  assert.ok(near.x < nearX && near.x > cell.x, 'Kein Teleportieren');
  assert.equal(far.x, farX);
  advance(world, 1);
  assert.equal(world.food.has(near.id), false);
  assert.equal(world.food.has(far.id), true);
  assert.equal(cell.mass, mass + 2);
});

test('Ohne Magnet und nach exakt 30 Sekunden bleibt entfernte Nahrung liegen', () => {
  const world = makeWorld(), player = human(world);
  const item = food(world, 950);
  step(world, 1 / 30);
  assert.equal(item.x, 950);
  special(world, player); step(world, 1 / 30);
  world.time = player.magnetUntil - 0.1;
  assert.ok(snapshot(world).players.find(p => p.id === player.id).magnetRemaining > 0);
  world.time = player.magnetUntil;
  step(world, 1 / 30);
  assert.equal(item.x, 950);
  assert.equal(snapshot(world).players.find(p => p.id === player.id).magnetRemaining, 0);
});

test('Weiterer Spezial-Bot erneuert auf 30 Sekunden statt die Laufzeit zu stapeln', () => {
  const world = makeWorld(), player = human(world);
  special(world, player); step(world, 1 / 30);
  world.time += 10;
  special(world, player, 'second'); step(world, 1 / 30);
  assert.equal(player.magnetUntil, world.time + 30);
  assert.equal(snapshot(world).players.find(p => p.id === player.id).magnetRemaining, 30);
});

test('Magnet gilt für alle eigenen Teilzellen und respektiert die Abgabe-Sperre', () => {
  const world = makeWorld(), player = human(world);
  special(world, player); step(world, 1 / 30);
  splitPlayer(world, player.id);
  Object.assign(player.cells[0], { x: 500, vx: 0, vy: 0 });
  Object.assign(player.cells[1], { x: 1100, vx: 0, vy: 0 });
  const left = food(world, 400), right = food(world, 1200);
  const locked = food(world, 1250, 800, { owner: player.id, unlockAt: world.time + 0.8 });
  step(world, 1 / 30);
  assert.ok(left.x > 400);
  assert.ok(right.x < 1200);
  assert.equal(locked.x, 1250);
  world.time += 0.8; step(world, 1 / 30);
  assert.ok(locked.x < 1250);
});

test('Überlappende Magnetfelder ziehen zum nächsten Zellrand; Nahrung zählt nur einmal', () => {
  const world = makeWorld(), a = human(world, 'a', 700), b = human(world, 'b', 1000);
  a.magnetUntil = b.magnetUntil = 30;
  const item = food(world, 890);
  step(world, 1 / 30);
  assert.ok(item.x > 890, 'Der nähere Spieler B zieht den Punkt an');
  advance(world, 1);
  assert.equal(world.food.has(item.id), false);
  assert.equal(a.cells[0].mass, 64);
  assert.equal(b.cells[0].mass, 66);
});

test('Magnet-Bot bleibt klein, sammelt keine Nahrung und respawnt als Spezial-Bot', () => {
  const world = makeWorld(), player = human(world), bot = special(world, player);
  player.cells[0].x = 1200;
  const item = food(world, bot.cells[0].x);
  step(world, 1 / 30);
  assert.equal(bot.cells[0].mass, 36);
  assert.equal(world.food.has(item.id), true);
  assert.equal(splitPlayer(world, bot.id), false);
  assert.equal(ejectMass(world, bot.id), false);
  assert.equal(dashPlayer(world, bot.id), false);
  world.food.clear(); player.cells[0].x = bot.cells[0].x;
  step(world, 1 / 30);
  assert.equal(bot.cells.length, 0);
  advance(world, 7);
  assert.equal(world.players.get(bot.id).cells.length, 0);
  advance(world, 1.2);
  const respawned = world.players.get(bot.id);
  assert.equal(respawned.botKind, 'magnet');
  assert.equal(respawned.cells[0].mass, 36);
  assert.ok(respawned.protectedUntil > world.time);
  assert.equal(respawned.magnetUntil, 0);
});

test('Tod und Neustart entfernen den Magnet, normale Gegner erben ihn nicht', () => {
  const world = makeWorld(), player = human(world);
  special(world, player); step(world, 1 / 30);
  const enemy = human(world, 'enemy'); enemy.cells[0].mass = 200;
  step(world, 1 / 30);
  assert.equal(player.cells.length, 0);
  assert.equal(player.magnetUntil, 0);
  assert.equal(enemy.magnetUntil, 0);
  assert.equal(snapshot(world).players.find(p => p.id === player.id).magnetRemaining, 0);
  assert.equal(addPlayer(world, player.id, 'Neustart').magnetUntil, 0);
});
