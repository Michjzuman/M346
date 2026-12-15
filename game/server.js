import { readFile } from 'node:fs/promises';
import { createGameServer } from './server/app.mjs';
import { createArenaManager, createEc2Discovery } from './server/services.mjs';

try {
  const mode = process.argv.includes('--web') ? 'web' : process.argv.includes('--arena') ? 'arena' : (process.env.MODE || 'standalone');
  if (!['standalone', 'web', 'arena'].includes(mode)) throw new Error('MODE muss standalone, web oder arena sein');
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT muss zwischen 1 und 65535 liegen');
  const config = JSON.parse(await readFile(new URL('./config/arenas.json', import.meta.url), 'utf8'));
  const integer = (name, fallback, min, max) => {
    const value = Number(process.env[name] ?? fallback);
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name}: Zahl zwischen ${min} und ${max} erwartet`);
    return value;
  };
  // ARENA_DISCOVERY=ec2: Web-Prozess findet Arena-Instanzen über ihren EC2-Tag statt über arenas.json.
  const discover = mode === 'web' && process.env.ARENA_DISCOVERY === 'ec2'
    ? await createEc2Discovery({ region: process.env.AWS_REGION || 'us-east-1', tag: process.env.ARENA_DISCOVERY_TAG || 'Role=arena', port: integer('ARENA_PORT', 3000, 1, 65535) })
    : undefined;
  // MANUAL_ARENA_TAG: Lobby darf in dieser Auto Scaling Group Arenas starten und entfernen.
  const arenaManager = mode === 'web' && process.env.MANUAL_ARENA_TAG
    ? await createArenaManager({ region: process.env.AWS_REGION || 'us-east-1', tag: process.env.MANUAL_ARENA_TAG })
    : undefined;
  const game = await createGameServer({
    discover, arenaManager,
    mode, title: process.env.GAME_TITLE || config.title, arenaId: process.env.ARENA_ID || 'local',
    metadata: process.env.INSTANCE_ID ? { instanceId: process.env.INSTANCE_ID, availabilityZone: process.env.AVAILABILITY_ZONE || 'local' } : undefined,
    arenas: process.env.ARENAS_JSON ? JSON.parse(process.env.ARENAS_JSON) : config.arenas,
    botCount: integer('BOT_COUNT', 6, 0, 200), foodCount: integer('FOOD_COUNT', 900, 0, 3000), maxPlayers: integer('MAX_PLAYERS', 40, 1, 100),
    demoControls: process.env.DEMO_CONTROLS ? process.env.DEMO_CONTROLS === 'true' : process.env.NODE_ENV !== 'production',
    adminKey: process.env.ADMIN_KEY || '',
    allowedOrigins: (process.env.ALLOWED_ORIGINS || '').split(',').filter(Boolean),
    cloud: { enableMetrics: process.env.ENABLE_METRICS === 'true' && mode !== 'web', highscoreTable: process.env.HIGHSCORE_TABLE || '', region: process.env.AWS_REGION || 'us-east-1' },
  });
  await game.listen(port, process.env.HOST || '0.0.0.0');
  console.log(`${process.env.GAME_TITLE || config.title} · ${mode} · http://localhost:${port} · ${game.identity.instanceId}`);
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true; game.drain();
    console.log('Arena schliesst. Spieler erhalten eine Wechselmeldung.');
    setTimeout(async () => { await game.close(); process.exit(0); }, 1200);
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
} catch (error) { console.error('Start fehlgeschlagen:', error.message); process.exit(1); }
