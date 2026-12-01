import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
const cwd = new URL('../', import.meta.url);
const config = JSON.parse(await readFile(new URL('../config/arenas.json', import.meta.url), 'utf8'));
const children = [];
let stopping = false;
function start(env) {
  const child = spawn(process.execPath, ['server.js'], { cwd, env: { ...process.env, ENABLE_METRICS: 'false', HIGHSCORE_TABLE: '', ...env }, stdio: 'inherit' });
  children.push(child);
  child.on('exit', code => { if (!stopping) { console.error('Ein Spielprozess wurde beendet:', code); stop(code || 1); } });
  child.on('error', error => { console.error(error.message); stop(1); });
}
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  Promise.all(children.map(child => child.exitCode !== null ? Promise.resolve() : new Promise(resolve => child.on('exit', resolve)))).then(() => process.exit(code));
  setTimeout(() => { for (const child of children) child.kill('SIGKILL'); process.exit(code); }, 6000).unref();
}
for (const arena of config.arenas) start({ MODE: 'arena', PORT: new URL(arena.endpoint).port, ARENA_ID: arena.id, INSTANCE_ID: 'local-' + arena.id, AVAILABILITY_ZONE: 'local', HOST: '127.0.0.1' });
start({ MODE: 'web', PORT: process.env.PORT || '3000', INSTANCE_ID: 'local-web', AVAILABILITY_ZONE: 'local', HOST: process.env.HOST || '0.0.0.0' });
process.on('SIGINT', () => stop()); process.on('SIGTERM', () => stop());
