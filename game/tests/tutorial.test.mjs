import test from 'node:test';
import assert from 'node:assert/strict';
const tutorial = await import('../public/tutorial.mjs').catch(() => ({}));
function create() {
  assert.equal(typeof tutorial.createTutorial, 'function', 'Lokales Tutorial fehlt');
  return tutorial.createTutorial({ name: 'Test', color: 1 });
}
const center = player => ({ x: player.cells.reduce((s, c) => s + c.x, 0) / player.cells.length, y: player.cells.reduce((s, c) => s + c.y, 0) / player.cells.length });
function moveTo(session, point, limit = 500) {
  for (let i = 0; i < limit && !session.view().complete; i++) {
    const p = center(session.world.players.get('tutorial-player'));
    session.input({ x: (point.x - p.x) / 60, y: (point.y - p.y) / 60 });
    session.tick(1 / 30);
    if (Math.hypot(point.x - p.x, point.y - p.y) < 4) break;
  }
}

test('Tutorial hat eine eigene deterministische Welt ohne Bots und ohne Arena-Verbindung', () => {
  const a = create(), b = create();
  assert.notEqual(a.world, b.world);
  assert.equal(a.world.players.size, 1);
  assert.equal(a.view().id, 'movement');
  assert.equal(a.state().players[0].name, 'Test');
  assert.equal(a.state().bots, 0);
  assert.equal(a.next(), false, 'Ohne erfüllte Aufgabe nicht überspringen');
});

test('Alle Tutorial-Aufgaben lassen sich durch echte Eingaben abschliessen, ohne Teleportieren', () => {
  const session = create();
  moveTo(session, session.view().marker);
  assert.equal(session.view().complete, true);
  session.next(); assert.equal(session.view().id, 'food');
  for (const item of [...session.world.food.values()]) moveTo(session, item);
  assert.equal(session.view().complete, true);
  session.next(); assert.equal(session.view().id, 'split');
  assert.equal(session.action('split'), true);
  session.tick(1 / 30);
  assert.equal(session.view().complete, true);
  session.next(); assert.equal(session.view().id, 'eject');
  assert.equal(session.action('eject'), true);
  session.tick(1 / 30);
  assert.equal(session.view().complete, true);
  session.next(); assert.equal(session.view().id, 'dash');
  session.input({ x: 1, y: 0 });
  const massBefore = session.state().players.find(p => p.id === 'tutorial-player').mass;
  assert.equal(session.action('dash'), true);
  assert.ok(session.state().players.find(p => p.id === 'tutorial-player').mass < massBefore);
  for (let i = 0; i < 20; i++) session.tick(1 / 30);
  assert.equal(session.view().complete, true);
  session.next(); assert.equal(session.view().id, 'eat');
  const prey = session.world.players.get('tutorial-target');
  moveTo(session, prey.cells[0], 1500);
  assert.equal(session.view().complete, true);
  assert.equal(prey.cells.length, 0);
  session.next();
  assert.equal(session.view().finished, true);
});

test('Tutorial-Menü kann die lokale Simulation wirklich pausieren', () => {
  const session = create();
  const time = session.world.time;
  session.tick(1 / 30, true);
  assert.equal(session.world.time, time);
  assert.equal(session.action('unknown'), false);
});
