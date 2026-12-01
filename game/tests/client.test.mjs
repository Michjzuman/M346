import test from 'node:test';
import assert from 'node:assert/strict';
const core = await import('../public/client-core.mjs').catch(() => ({}));

test('Maus und Touch liefern nur begrenzte Steuerrichtungen', () => {
  assert.equal(typeof core.inputVector, 'function', 'Client-Steuerung fehlt');
  assert.deepEqual(core.inputVector(0, 0), { x: 0, y: 0 });
  const vector = core.inputVector(2000, 2000);
  assert.ok(Math.hypot(vector.x, vector.y) <= 1.000001);
  assert.ok(core.inputVector(30, 0).x < 1);
  assert.deepEqual(core.inputVector(NaN, Infinity), { x: 0, y: 0 });
});

test('Automatischer Arena-Wechsel überspringt offline, volle und schliessende Arenas', () => {
  assert.equal(typeof core.chooseArena, 'function', 'Arena-Auswahl fehlt');
  const arenas = [
    { id: 'off', online: false }, { id: 'full', online: true, players: 40, capacity: 40 },
    { id: 'old', online: true, players: 1, capacity: 40 }, { id: 'new', online: true, players: 0, capacity: 40 },
  ];
  assert.equal(core.chooseArena(arenas, 'old').id, 'new');
  assert.equal(core.chooseArena(arenas.slice(0, 2)), null);
});

test('Kamera folgt dem gewichteten Mittelpunkt der eigenen Zellen', () => {
  assert.equal(typeof core.centerOf, 'function', 'Kameraberechnung fehlt');
  assert.deepEqual(core.centerOf([{ x: 0, y: 0, mass: 100 }, { x: 200, y: 100, mass: 100 }]), { x: 100, y: 50, mass: 200 });
  assert.equal(core.centerOf([]), null);
});

test('Überlebenszeit wird lesbar formatiert', () => {
  assert.equal(typeof core.formatTime, 'function', 'Zeitformatierung fehlt');
  assert.equal(core.formatTime(0), '0:00');
  assert.equal(core.formatTime(125), '2:05');
});
