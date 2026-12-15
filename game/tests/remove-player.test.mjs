import test from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { createGameServer } from '../server/app.mjs';

const start = async (t, options) => {
  const game = await createGameServer({ metadata: { instanceId: 'test', availabilityZone: 'local' }, foodCount: 0, botCount: 2, magnetBotCount: 1, demoControls: true, ...options });
  await game.listen(0, '127.0.0.1'); t.after(() => game.close());
  return { ...game, url: `http://127.0.0.1:${game.http.address().port}` };
};
const setup = async (t, key = 'geheim-123456') => {
  const arena = await start(t, { mode: 'arena', adminKey: key });
  const web = await start(t, { mode: 'web', arenas: [{ id: 'a', name: 'Arena 1', endpoint: arena.url }] });
  const remove = (id, adminKey) => fetch(`${web.url}/api/arenas/a/players/${encodeURIComponent(id)}`, { method: 'DELETE', headers: adminKey ? { 'x-admin-key': adminKey } : {} });
  const join = async name => {
    const socket = connect(web.url + '/arena/a', { transports: ['websocket'], forceNew: true, reconnection: false });
    t.after(() => socket.disconnect());
    const welcome = new Promise(resolve => socket.once('welcome', resolve));
    socket.emit('join', { name });
    return { socket, id: (await welcome).id };
  };
  return { arena, web, remove, join };
};

test('Einzelner Bot wird ohne Schlüssel entfernt und kommt nicht zurück', async t => {
  const { arena, remove } = await setup(t);
  const response = await remove('bot-0');
  assert.equal(response.status, 200); assert.equal((await response.json()).bot, true);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual([...arena.world.players.keys()], ['bot-1', 'magnet-bot-0']);
  assert.equal((await remove('bot-0')).status, 404);
});

test('Echter Spieler nur mit richtigem Schlüssel; er erhält eine Meldung, andere bleiben', async t => {
  const { arena, remove, join } = await setup(t);
  const victim = await join('Opfer'), other = await join('Andere');
  assert.equal((await remove(victim.id)).status, 401);
  assert.equal((await remove(victim.id, 'falsch')).status, 401);
  assert.ok(arena.world.players.has(victim.id));
  const message = new Promise(resolve => victim.socket.once('game-error', resolve));
  const closed = new Promise(resolve => victim.socket.once('disconnect', resolve));
  assert.equal((await remove(victim.id, 'geheim-123456')).status, 200);
  assert.match((await message).message, /entfernt/); await closed;
  assert.ok(!arena.world.players.has(victim.id));
  assert.ok(arena.world.players.has(other.id)); assert.ok(other.socket.connected);
});

test('Ohne eingerichteten Schlüssel oder Demo-Steuerung bleiben Spieler geschützt', async t => {
  const { remove, join } = await setup(t, '');
  assert.equal((await remove((await join('Gast')).id, 'egal')).status, 403);
  const locked = await start(t, { mode: 'arena', demoControls: false, adminKey: 'geheim-123456' });
  assert.equal((await fetch(locked.url + '/api/players/bot-0', { method: 'DELETE', headers: { 'x-admin-key': 'geheim-123456' } })).status, 403);
});
