import express from 'express';
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { io as connect } from 'socket.io-client';
import { createWorld, addPlayer, removePlayer, setInput, splitPlayer, ejectMass, dashPlayer, snapshot, randomBotName, COLORS } from './engine.mjs';
import { arenaIdentity, createCloudServices, readMetadata } from './services.mjs';

export async function createGameServer(options = {}) {
  const mode = options.mode || 'standalone';
  const arenaId = options.arenaId || 'local';
  const identity = arenaIdentity(options.metadata || await readMetadata(), arenaId);
  const world = mode === 'web' ? null : createWorld({ size: 3000, foodCount: options.foodCount ?? 900, botCount: options.botCount ?? 6, magnetBotCount: options.magnetBotCount ?? 1, maxPlayers: options.maxPlayers ?? 40 });
  const demoControls = options.demoControls ?? process.env.NODE_ENV !== 'production';
  const cloud = await createCloudServices({ instanceId: identity.instanceId, ...options.cloud });
  const app = express(), http = createServer(app);
  let draining = false, tick = 0, botSerial = 0, closed = false, gatewayNamespace;
  const bridges = new Set();
  const allowed = origin => !origin || (options.allowedOrigins || []).includes(origin);
  const sameHost = (origin, host) => { try { return new URL(origin).host === host; } catch { return false; } };
  const io = new Server(http, {
    transports: ['websocket'], maxHttpBufferSize: 2048, perMessageDeflate: false,
    allowRequest: (req, callback) => callback(null, !draining && (allowed(req.headers.origin) || sameHost(req.headers.origin, req.headers.host))),
  });
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; img-src 'self' data:; frame-ancestors 'none'" });
    if (['POST', 'DELETE'].includes(req.method) && !allowed(req.headers.origin) && !sameHost(req.headers.origin, req.headers.host)) return res.status(403).json({ error: 'Fremder Origin' });
    next();
  });
  const stats = () => ({
    ...identity, status: draining ? 'draining' : 'ok', draining, mode, demoControls, capacity: world?.maxPlayers ?? 0,
    players: world ? [...world.players.values()].filter(p => !p.bot).length : 0,
    bots: world ? [...world.players.values()].filter(p => p.bot).length : 0,
  });
  app.get('/health', (req, res) => res.status(draining ? 503 : 200).json({ status: draining ? 'draining' : 'ok' }));
  app.get('/api/stats', (req, res) => res.json(stats()));
  app.get('/api/config', (req, res) => res.json({ title: options.title || 'cloud-arena', mode, demoControls, colors: COLORS }));
  let scoreCache = null, scoreCacheAt = 0;
  app.get('/api/highscores', async (req, res) => {
    try {
      if (!scoreCache || Date.now() - scoreCacheAt > 15000) { scoreCache = await cloud.highscores(); scoreCacheAt = Date.now(); }
      res.json({ enabled: cloud.highscoresEnabled, scores: scoreCache });
    } catch (error) { console.error('Rangliste:', error.message); res.status(503).json({ error: 'Rangliste vorübergehend nicht verfügbar' }); }
  });

  const parseRegistry = list => {
    const parsed = (list || []).map(arena => {
      if (!/^[a-zA-Z0-9_-]{1,40}$/.test(arena.id)) throw new Error('Ungültige Arena-ID');
      const endpoint = new URL(arena.endpoint);
      if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('Arena benötigt HTTP(S)-Adresse');
      return { ...arena, endpoint: endpoint.origin };
    });
    if (new Set(parsed.map(a => a.id)).size !== parsed.length) throw new Error('Arena-IDs müssen eindeutig sein');
    return parsed;
  };
  // Mit options.discover (z. B. EC2-Tags) wird die Arena-Liste laufend erneuert, damit neue
  // ASG-Instanzen automatisch erscheinen und beendete verschwinden.
  let registry = options.discover ? [] : parseRegistry(options.arenas);
  const refreshRegistry = async () => {
    try { registry = parseRegistry(await options.discover()); }
    catch (error) { console.error('Arena-Discovery:', error.message); }
  };
  if (mode === 'web' && options.discover) await refreshRegistry();
  const discoveryTimer = mode === 'web' && options.discover ? setInterval(refreshRegistry, options.discoveryInterval ?? 10000) : null;
  const getRemote = async (arena, path, method = 'GET') => {
    const response = await fetch(arena.endpoint + path, { method, signal: AbortSignal.timeout(1500) });
    if (!response.ok) throw new Error(`Arena antwortet mit HTTP ${response.status}`);
    return response.json();
  };
  const listArena = async arena => {
    try {
      const remote = await getRemote(arena, '/api/stats');
      return { ...remote, id: arena.id, name: arena.name, online: !remote.draining, namespace: '/arena/' + arena.id };
    } catch { return { id: arena.id, name: arena.name, online: false, starting: Date.now() - (arena.launchedAt || 0) < 300000, players: 0, bots: 0, capacity: 40, color: '#63706c' }; }
  };
  const digest = value => createHash('sha256').update(String(value)).digest();
  const isAdmin = req => Boolean(options.adminKey) && timingSafeEqual(digest(req.get('x-admin-key') || ''), digest(options.adminKey));
  // Arenas per Knopf starten: kostet Geld, darum nur mit Admin-Schlüssel.
  const manager = mode === 'web' && options.adminKey ? options.arenaManager : null;
  let manualCache = null, manualCacheAt = 0;
  const manualStatus = async () => {
    // Jede offene Lobby fragt alle 5 s; AWS wird trotzdem höchstens alle 5 s einmal gefragt.
    if (Date.now() - manualCacheAt > 5000) {
      manualCacheAt = Date.now();
      try { manualCache = await manager.status(); } catch (error) { console.error('Manuelle Arenas:', error.message); manualCache = null; }
    }
    return manualCache;
  };
  const manageArenas = task => async (req, res) => {
    if (!manager) return res.status(403).json({ error: 'Arenas können hier nicht manuell erstellt werden' });
    if (!isAdmin(req)) return res.status(401).json({ error: 'Admin-Schlüssel fehlt oder ist falsch' });
    try { manualCache = await task(); manualCacheAt = Date.now(); res.json({ manual: manualCache }); }
    catch (error) {
      if (!error.status) console.error('Manuelle Arenas:', error.message);
      res.status(error.status || 503).json({ error: error.status ? error.message : 'AWS hat den Auftrag abgelehnt' });
    }
  };
  app.get('/api/arenas', async (req, res) => {
    const arenas = mode === 'web' ? await Promise.all(registry.map(listArena)) : [{ ...stats(), name: 'Arena ' + identity.colorName, online: !draining, namespace: '/' }];
    res.json({ arenas, ...(manager ? { manual: await manualStatus() } : {}) });
  });
  app.post('/api/arenas', manageArenas(() => manager.create()));
  // Entfernt eine manuelle Arena, in der niemand spielt.
  app.delete('/api/arenas', manageArenas(async () => {
    const arenas = await Promise.all(registry.map(listArena));
    return manager.removeEmpty(arenas.filter(a => a.online && a.players === 0).map(a => a.id));
  }));

  const botControl = (req, res) => {
    if (!demoControls || !world || draining) return res.status(403).json({ error: 'Demo-Steuerung deaktiviert' });
    if (req.method === 'DELETE') {
      for (const player of world.players.values()) if (player.bot) removePlayer(world, player.id);
    } else {
      const count = req.query.count === undefined ? 50 : Number(req.query.count);
      const current = stats().bots;
      if (!Number.isInteger(count) || count < 1 || count > 100 || current + count > 200) return res.status(400).json({ error: '1–100 Bots pro Aufruf, höchstens 200 pro Arena' });
      for (let i = 0; i < count; i++) addPlayer(world, `demo-${++botSerial}`, randomBotName(world), botSerial % COLORS.length, true);
    }
    res.json(stats());
  };
  app.post('/api/bots', botControl); app.delete('/api/bots', botControl);
  app.all('/api/arenas/:id/bots', async (req, res) => {
    if (!['POST', 'DELETE'].includes(req.method)) return res.sendStatus(405);
    if (!demoControls) return res.status(403).json({ error: 'Demo-Steuerung deaktiviert' });
    const arena = registry.find(a => a.id === req.params.id);
    if (!arena) return res.sendStatus(404);
    try { res.json(await getRemote(arena, '/api/bots?count=' + encodeURIComponent(req.query.count ?? 50), req.method)); }
    catch { res.status(503).json({ error: 'Arena oder Demo-Steuerung nicht verfügbar' }); }
  });

  // Einzelne Bots oder Spieler entfernen. Bots: Demo-Steuerung genügt. Echte Spieler: zusätzlich
  // Admin-Schlüssel, sonst könnte jeder Besucher andere aus dem Spiel werfen.
  app.delete('/api/players/:playerId', (req, res) => {
    if (!demoControls || !world || draining) return res.status(403).json({ error: 'Demo-Steuerung deaktiviert' });
    const player = world.players.get(req.params.playerId);
    if (!player) return res.status(404).json({ error: 'Spieler ist nicht mehr in der Arena' });
    if (!player.bot && !options.adminKey) return res.status(403).json({ error: 'Kein Admin-Schlüssel eingerichtet: nur Bots können entfernt werden' });
    if (!player.bot && !isAdmin(req)) return res.status(401).json({ error: 'Admin-Schlüssel fehlt oder ist falsch' });
    removePlayer(world, player.id);
    const socket = io.of('/').sockets.get(player.id);
    if (socket) { socket.emit('game-error', { message: 'Du wurdest aus der Arena entfernt.' }); socket.disconnect(true); }
    res.json({ removed: player.name, bot: player.bot });
  });
  app.delete('/api/arenas/:id/players/:playerId', async (req, res) => {
    if (!demoControls) return res.status(403).json({ error: 'Demo-Steuerung deaktiviert' });
    const arena = registry.find(a => a.id === req.params.id);
    if (!arena) return res.status(404).json({ error: 'Unbekannte Arena' });
    try {
      const response = await fetch(arena.endpoint + '/api/players/' + encodeURIComponent(req.params.playerId), {
        method: 'DELETE', headers: { 'x-admin-key': req.get('x-admin-key') || '' }, signal: AbortSignal.timeout(1500),
      });
      res.status(response.status).json(await response.json());
    } catch { res.status(503).json({ error: 'Arena nicht erreichbar' }); }
  });

  if (world) io.on('connection', socket => {
    if (io.of('/').sockets.size > world.maxPlayers + 10) return socket.disconnect(true);
    let joined = false, messageCount = 0, windowStart = Date.now();
    const joinTimeout = setTimeout(() => { if (!joined) socket.disconnect(true); }, 10000);
    const on = (event, handler) => socket.on(event, value => {
      if (Date.now() - windowStart > 1000) { windowStart = Date.now(); messageCount = 0; }
      if (++messageCount > 100 || draining) return;
      handler(value);
    });
    on('join', (data = {}) => {
      if (!data || typeof data !== 'object') return;
      if (!joined && stats().players >= world.maxPlayers) return socket.emit('game-error', { message: 'Diese Arena ist voll. Wähle eine andere.' });
      const player = addPlayer(world, socket.id, data.name, data.color);
      joined = true; clearTimeout(joinTimeout); socket.data.scoreSaved = false;
      socket.emit('welcome', { id: player.id, arena: identity, size: world.size });
      socket.emit('state', snapshot(world));
    });
    on('input', data => setInput(world, socket.id, data));
    on('split', () => splitPlayer(world, socket.id));
    on('eject', () => ejectMass(world, socket.id));
    on('dash', () => dashPlayer(world, socket.id));
    on('latency', stamp => { if (Number.isFinite(stamp)) socket.emit('latency', stamp); });
    socket.on('disconnect', () => { clearTimeout(joinTimeout); removePlayer(world, socket.id); });
  });

  if (mode === 'web') {
    gatewayNamespace = io.of(/^\/arena\/[a-zA-Z0-9_-]+$/);
    gatewayNamespace.use((socket, next) => registry.some(a => '/arena/' + a.id === socket.nsp.name) ? next() : next(new Error('Unbekannte Arena')))
      .on('connection', socket => {
        const arena = registry.find(a => '/arena/' + a.id === socket.nsp.name);
        const upstream = connect(arena.endpoint, { transports: ['websocket'], reconnection: false, timeout: 2500, forceNew: true });
        bridges.add(upstream);
        let queuedJoin = null, count = 0, start = Date.now();
        upstream.on('connect', () => { if (queuedJoin) { upstream.emit('join', queuedJoin); queuedJoin = null; } });
        for (const event of ['welcome', 'state', 'latency', 'shutdown', 'game-error']) upstream.on(event, data => event === 'state' ? socket.volatile.emit(event, data) : socket.emit(event, data));
        for (const event of ['join', 'input', 'split', 'eject', 'dash', 'latency']) socket.on(event, data => {
          if (Date.now() - start > 1000) { start = Date.now(); count = 0; }
          if (++count > 90) return;
          if (upstream.connected) upstream.emit(event, data);
          else if (event === 'join') queuedJoin = data;
        });
        upstream.on('connect_error', () => { socket.emit('game-error', { message: 'Arena nicht erreichbar. Wähle eine andere Arena.' }); socket.disconnect(); });
        upstream.on('disconnect', () => { socket.emit('arena-lost'); socket.disconnect(); });
        socket.on('disconnect', () => { upstream.disconnect(); bridges.delete(upstream); });
      });
  }
  if (mode !== 'arena') app.use(express.static(fileURLToPath(new URL('../public/', import.meta.url))));
  app.use((req, res) => res.status(404).json({ error: 'Nicht gefunden' }));

  const loop = world ? setInterval(() => {
    if (draining) return;
    stepAndScores();
    if (++tick % 2 === 0 && io.of('/').sockets.size > 0) io.of('/').volatile.emit('state', snapshot(world));
  }, 1000 / 30) : null;
  function stepAndScores() {
    // Feste Simulationsschritte: Ein langsamer Server beschleunigt keine Spieler.
    engineStep(world, 1 / 30);
    for (const socket of io.of('/').sockets.values()) {
      const player = world.players.get(socket.id);
      if (player && !player.cells.length && !socket.data.scoreSaved) {
        socket.data.scoreSaved = true;
        cloud.recordScore({ name: player.name, score: Math.round(player.best), arena: identity.instanceId }).catch(error => console.error('Highscore:', error.message));
      }
    }
  }
  const metricTimer = world && options.cloud?.enableMetrics ? setInterval(() => cloud.publishPlayers(stats().players).catch(error => console.error('Metrik:', error.message)), 60000) : null;
  return {
    http, io, world, identity,
    listen(port = 3000, host = '0.0.0.0') { return new Promise((resolve, reject) => { http.once('error', reject); http.listen(port, host, () => { http.off('error', reject); resolve(); }); }); },
    drain() { draining = true; const data = { message: 'Diese Arena schliesst – du wirst in eine neue Arena verschoben' }; io.of('/').emit('shutdown', data); gatewayNamespace?.emit('shutdown', data); },
    async close() {
      if (closed) return; closed = true;
      clearInterval(loop); clearInterval(metricTimer); clearInterval(discoveryTimer); options.discover?.close?.(); options.arenaManager?.close?.();
      for (const bridge of bridges) bridge.disconnect();
      cloud.close();
      await new Promise(resolve => io.close(resolve));
      if (http.listening) await new Promise(resolve => http.close(resolve));
    },
  };
}
import { step as engineStep } from './engine.mjs';
