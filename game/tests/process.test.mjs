import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { io } from 'socket.io-client';

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
test('Echter Server-Prozess startet über server.js und verarbeitet SIGTERM', { timeout: 12000 }, async t => {
  const reservation = createServer();
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const port = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', INSTANCE_ID: 'local-process-test', AVAILABILITY_ZONE: 'local', MODE: 'standalone', BOT_COUNT: '0', ENABLE_METRICS: 'false', HIGHSCORE_TABLE: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = ''; child.stdout.on('data', chunk => output += chunk); child.stderr.on('data', chunk => output += chunk);
  t.after(() => { if (child.exitCode === null) child.kill('SIGKILL'); });
  const exit = once(child, 'exit');
  const url = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { ready = (await fetch(url + '/health')).ok; } catch {}
    if (ready || child.exitCode !== null) break;
    await delay(50);
  }
  assert.ok(ready, output);
  const socket = io(url, { transports: ['websocket'], reconnection: false });
  t.after(() => socket.disconnect());
  await once(socket, 'connect');
  const welcome = once(socket, 'welcome'); socket.emit('join', { name: 'Signal-Test' }); await welcome;
  const shutdown = once(socket, 'shutdown');
  child.kill('SIGTERM');
  const [notice] = await shutdown;
  assert.ok(notice.message.includes('Arena schliesst'));
  assert.equal((await fetch(url + '/health')).status, 503);
  const [code, signal] = await exit;
  assert.equal(code, 0, output);
  assert.equal(signal, null);
  assert.ok(output.includes('cloud-arena'));
});
