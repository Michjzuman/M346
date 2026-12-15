// Gemeinsame Spielregeln: im Multiplayer entscheidet der Server, im Tutorial der lokale Browser.
import { SpatialGrid } from './spatial-grid.mjs';
export const COLORS = ['#b5ed72', '#77d8e8', '#b3a0ff', '#ffb27d', '#fa91af', '#f0d96f'];
export const MIN_CELL_MASS = 16;
export const DASH_COST = 0.05;
export const DASH_COOLDOWN = 3;
export const MAGNET_DURATION = 30;
// Reichweite ab Zellrand; Nahrung bewegt sich mit begrenzter Geschwindigkeit zur nächsten Magnetzelle.
export const MAGNET_RANGE = 220;
const MAGNET_PULL_SPEED = 320;
export const radius = mass => Math.sqrt(mass) * 4;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const massOf = player => player.cells.reduce((sum, cell) => sum + cell.mass, 0);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function randomGenerator(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let n = state;
    n = Math.imul(n ^ n >>> 15, n | 1);
    n ^= n + Math.imul(n ^ n >>> 7, n | 61);
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}

// Bot-Namen: einzeln ("Mochi") oder kombiniert ("Turbo Mochi"), höchstens 18 Zeichen.
const BOT_PREFIXES = ['Turbo', 'Mini', 'Mega', 'Captain', 'Lady', 'Sir', 'Dr.', 'Ninja', 'Cosmo', 'Neon', 'Retro', 'Hyper', 'Crazy', 'Lucky', 'Shadow', 'Cyber', 'Frosty', 'Funky', 'Sleepy', 'Hungry', 'Speedy', 'Sneaky', 'Royal', 'Wild'];
const BOT_NAMES = ['Mochi', 'Kiwi', 'Orbit', 'Pixel', 'Nori', 'Pebble', 'Nova', 'Echo', 'Miso', 'Pico', 'Luma', 'Tofu', 'Waffle', 'Panda', 'Comet', 'Ramen', 'Bubbles', 'Cookie', 'Falcon', 'Gecko', 'Mango', 'Nacho', 'Otter', 'Pretzel', 'Quark', 'Rocket', 'Saturn', 'Taco', 'Vortex', 'Wasabi', 'Yeti', 'Zebra', 'Koala', 'Nugget', 'Pickle', 'Raptor', 'Biscuit', 'Cactus', 'Donut', 'Fuchs'];

// Zufälliger Name, den gerade niemand in der Arena trägt. Eigener Zufallsgenerator, damit
// Namen weder Startpunkte noch Nahrung beeinflussen.
export function randomBotName(world) {
  const used = new Set([...world.players.values()].map(player => player.name.toLowerCase()));
  const pick = list => list[Math.floor(world.nameRandom() * list.length)];
  let name;
  for (let attempt = 0; attempt < 40; attempt++) {
    name = world.nameRandom() < 0.4 ? pick(BOT_NAMES) : `${pick(BOT_PREFIXES)} ${pick(BOT_NAMES)}`;
    if (!used.has(name.toLowerCase())) return name;
  }
  let number = 2;
  while (used.has(`${name} ${number}`.toLowerCase())) number++;
  return `${name} ${number}`;
}
const randomBotColor = world => Math.floor(world.nameRandom() * COLORS.length);

export function createWorld({ size = 4200, foodCount = 1200, botCount = 8, magnetBotCount = 1, seed = Date.now(), maxPlayers = 40 } = {}) {
  const world = {
    size, foodCount, maxPlayers, time: 0, serial: 0,
    players: new Map(), food: new Map(), random: randomGenerator(seed), nameRandom: randomGenerator(seed ^ 0x5bd1e995),
  };
  for (let i = 0; i < foodCount; i++) spawnFood(world);
  for (let i = 0; i < botCount; i++) {
    const bot = addPlayer(world, `bot-${i}`, randomBotName(world), randomBotColor(world), true);
    bot.cells[0].mass = 40 + world.random() * 100;
  }
  for (let i = 0; i < magnetBotCount; i++) addPlayer(world, `magnet-bot-${i}`, 'Magnet', 1, true, 'magnet');
  return world;
}

function spawnFood(world) {
  const item = {
    id: ++world.serial, x: 20 + world.random() * (world.size - 40),
    y: 20 + world.random() * (world.size - 40), mass: 2,
    color: Math.floor(world.random() * COLORS.length), vx: 0, vy: 0,
  };
  world.food.set(item.id, item);
  return item;
}

function spawnPoint(world) {
  // Wähle von mehreren zufälligen Startpunkten den mit dem grössten Abstand zu Gegnern.
  let best = { x: world.size / 2, y: world.size / 2 };
  let bestGap = -Infinity;
  for (let i = 0; i < 18; i++) {
    const candidate = { x: 80 + world.random() * (world.size - 160), y: 80 + world.random() * (world.size - 160) };
    let gap = world.size;
    for (const player of world.players.values()) {
      for (const cell of player.cells) gap = Math.min(gap, distance(candidate, cell) - radius(cell.mass));
    }
    if (gap > bestGap) { best = candidate; bestGap = gap; }
  }
  return best;
}

export function addPlayer(world, id, name, color = 0, bot = false, botKind = null) {
  const existing = world.players.get(id);
  if (existing?.cells.length) return existing;
  const point = spawnPoint(world);
  const initialMass = bot && botKind === 'magnet' ? 36 : 64;
  const cleanName = typeof name === 'string' ? name.replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim().slice(0, 18) : '';
  const player = {
    id, name: cleanName || 'Gast', color: Number.isInteger(color) ? clamp(color, 0, COLORS.length - 1) : 0,
    bot, botKind: bot && botKind === 'magnet' ? 'magnet' : null,
    cells: [{ id: ++world.serial, ...point, mass: initialMass, vx: 0, vy: 0, mergeAt: 0 }],
    input: { x: 0, y: 0 }, direction: { x: 1, y: 0 }, protectedUntil: world.time + 3,
    splitAt: -Infinity, ejectAt: -Infinity, dashAt: -Infinity, dashUntil: 0, bornAt: world.time, kills: 0, best: initialMass, killedBy: null,
    thinkAt: 0, respawnAt: 0, magnetUntil: 0,
  };
  world.players.set(id, player);
  return player;
}

export function removePlayer(world, id) { world.players.delete(id); }

export function setInput(world, id, input) {
  const player = world.players.get(id);
  if (!player || !input || typeof input !== 'object') return;
  if (input.target !== undefined) {
    if (!input.target || !Number.isFinite(input.target.x) || !Number.isFinite(input.target.y)) return;
    const target = { x: clamp(input.target.x, 0, world.size), y: clamp(input.target.y, 0, world.size) };
    player.input = { target };
    const mass = massOf(player);
    if (mass > 0) {
      const center = player.cells.reduce((sum, cell) => ({ x: sum.x + cell.x * cell.mass / mass, y: sum.y + cell.y * cell.mass / mass }), { x: 0, y: 0 });
      const dx = target.x - center.x, dy = target.y - center.y, length = Math.hypot(dx, dy);
      if (length > 0.01) player.direction = { x: dx / length, y: dy / length };
    }
    return;
  }
  if (!Number.isFinite(input.x) || !Number.isFinite(input.y)) return;
  // Richtungssteuerung bleibt für Tastatur und Bots erhalten. Null löscht auch ein altes Mausziel.
  let x = clamp(input.x, -100, 100), y = clamp(input.y, -100, 100);
  const length = Math.hypot(x, y);
  if (length > 1) { x /= length; y /= length; }
  player.input = { x, y };
  if (length > 0.01) player.direction = { x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) };
}

function cellInput(player, cell) {
  if (!player.input.target) return player.input;
  const dx = player.input.target.x - cell.x, dy = player.input.target.y - cell.y;
  // Jede Zelle bremst erst in ihrer eigenen Zielnähe ab, nicht relativ zur Bildschirmmitte.
  const divisor = Math.max(30, radius(cell.mass), Math.hypot(dx, dy));
  return { x: dx / divisor, y: dy / divisor };
}

function cellDirection(player, cell) {
  if (!player.input.target) return player.direction;
  const input = cellInput(player, cell), length = Math.hypot(input.x, input.y);
  return length > 0.001 ? { x: input.x / length, y: input.y / length } : player.direction;
}

export function splitPlayer(world, id) {
  const player = world.players.get(id);
  if (!player || player.botKind === 'magnet' || world.time - player.splitAt < 0.65) return false;
  let changed = false;
  for (const cell of [...player.cells]) {
    // Nur die Mindestmasse begrenzt das Teilen, nicht eine feste Anzahl Zellen.
    if (cell.mass < MIN_CELL_MASS * 2) continue;
    const direction = cellDirection(player, cell);
    cell.mass /= 2;
    cell.mergeAt = world.time + 12;
    const r = radius(cell.mass);
    player.cells.push({
      id: ++world.serial, x: cell.x + direction.x * r, y: cell.y + direction.y * r,
      mass: cell.mass, vx: direction.x * 620, vy: direction.y * 620,
      mergeAt: world.time + 12,
    });
    changed = true;
  }
  if (changed) player.splitAt = world.time;
  return changed;
}

// Dash-Kosten gelten proportional für jede eigene Zelle; Client-Werte werden nicht verwendet.
export function dashPlayer(world, id) {
  const player = world.players.get(id);
  if (!player?.cells.length || player.botKind === 'magnet' || world.time - player.dashAt < DASH_COOLDOWN) return false;
  if (player.cells.some(cell => cell.mass * (1 - DASH_COST) < MIN_CELL_MASS)) return false;
  for (const cell of player.cells) {
    const direction = cellDirection(player, cell);
    cell.mass *= 1 - DASH_COST;
    cell.vx = direction.x * 920;
    cell.vy = direction.y * 920;
  }
  player.dashAt = world.time;
  player.dashUntil = world.time + 0.4;
  return true;
}

export function ejectMass(world, id) {
  const player = world.players.get(id);
  if (!player || player.botKind === 'magnet' || world.time - player.ejectAt < 0.2 || world.food.size > world.foodCount + 350) return false;
  let changed = false;
  for (const cell of player.cells) {
    if (cell.mass < 40) continue;
    const direction = cellDirection(player, cell);
    cell.mass -= 8;
    const r = radius(cell.mass) + 18;
    const item = {
      id: ++world.serial, x: cell.x + direction.x * r, y: cell.y + direction.y * r,
      mass: 6, color: player.color, vx: direction.x * 430, vy: direction.y * 430,
      owner: id, unlockAt: world.time + 0.8, expiresAt: world.time + 25,
    };
    world.food.set(item.id, item);
    changed = true;
  }
  if (changed) player.ejectAt = world.time;
  return changed;
}

function think(world, player) {
  if (world.time < player.thinkAt) return;
  player.thinkAt = world.time + 0.25 + world.random() * 0.2;
  if (player.botKind === 'magnet') {
    // Langsam umherstreifen, ohne Nahrung zu sammeln oder andere Spieler zu jagen.
    player.thinkAt = world.time + 1.5;
    const angle = world.random() * Math.PI * 2;
    setInput(world, player.id, { x: Math.cos(angle) * 0.55, y: Math.sin(angle) * 0.55 });
    return;
  }
  const cell = player.cells[0];
  let target = null;
  let nearest = Infinity;
  let danger = null;
  let dangerDistance = 400;
  for (const other of world.players.values()) {
    if (other.id === player.id || other.protectedUntil > world.time) continue;
    for (const enemy of other.cells) {
      const d = distance(cell, enemy);
      if (enemy.mass > cell.mass * 1.2 && d < dangerDistance) { danger = enemy; dangerDistance = d; }
      if (cell.mass > enemy.mass * 1.3 && d < 550 && d < nearest) { target = enemy; nearest = d; }
    }
  }
  if (danger) { setInput(world, player.id, { x: (cell.x - danger.x) / 100, y: (cell.y - danger.y) / 100 }); return; }
  if (!target) {
    for (const item of world.food.values()) {
      const d = distance(cell, item);
      if (d < nearest) { target = item; nearest = d; }
    }
  }
  if (target) setInput(world, player.id, { x: (target.x - cell.x) / 50, y: (target.y - cell.y) / 50 });
}

function moveAndMerge(world, player, dt) {
  const center = { x: 0, y: 0 }, damping = Math.exp(-6 * dt);
  for (const cell of player.cells) { center.x += cell.x / player.cells.length; center.y += cell.y / player.cells.length; }
  for (const cell of player.cells) {
    const speed = 215 / Math.pow(Math.max(MIN_CELL_MASS, cell.mass) / 36, 0.16);
    const input = cellInput(player, cell);
    const canMerge = world.time >= cell.mergeAt;
    // Bei Maussteuerung treffen sich die Zellen am Ziel statt zum Gruppenmittelpunkt gezogen zu werden.
    const attraction = !player.input.target && canMerge && player.cells.length > 1 ? 1.6 : 0;
    cell.x += (input.x * speed + cell.vx + (center.x - cell.x) * attraction) * dt;
    cell.y += (input.y * speed + cell.vy + (center.y - cell.y) * attraction) * dt;
    cell.vx *= damping; cell.vy *= damping;
    if (cell.mass > 160) cell.mass -= (cell.mass - 160) * 0.008 * dt;
  }
  const radii = player.cells.map(cell => radius(cell.mass));
  for (let i = 0; i < player.cells.length; i++) {
    const a = player.cells[i];
    for (let j = i + 1; j < player.cells.length; j++) {
      const b = player.cells[j], combinedRadius = radii[i] + radii[j];
      const dx = a.x - b.x, dy = a.y - b.y;
      if (Math.abs(dx) >= combinedRadius || Math.abs(dy) >= combinedRadius) continue;
      const d = Math.hypot(dx, dy);
      if (d >= combinedRadius) continue;
      if (world.time >= a.mergeAt && world.time >= b.mergeAt && d < combinedRadius * 0.65) {
        const sum = a.mass + b.mass;
        a.x = (a.x * a.mass + b.x * b.mass) / sum;
        a.y = (a.y * a.mass + b.y * b.mass) / sum;
        a.mass = sum;
        radii[i] = radius(sum); radii.splice(j, 1);
        player.cells.splice(j--, 1);
      } else if (world.time < a.mergeAt || world.time < b.mergeAt) {
        const dx = d > 0.001 ? (a.x - b.x) / d : 1;
        const dy = d > 0.001 ? (a.y - b.y) / d : 0;
        const push = (combinedRadius - d) * 0.5;
        a.x += dx * push; a.y += dy * push;
        b.x -= dx * push; b.y -= dy * push;
      }
    }
  }
  for (const cell of player.cells) {
    const r = Math.min(world.size / 2, radius(cell.mass));
    cell.x = clamp(cell.x, r, world.size - r);
    cell.y = clamp(cell.y, r, world.size - r);
  }
}

export function step(world, dt) {
  dt = clamp(dt, 0, 0.1);
  world.time += dt;
  for (const player of world.players.values()) {
    if (!player.cells.length) {
      if (player.bot && world.time > player.respawnAt) {
        // Gefressene Bots kommen als neuer Gegner zurück; der Magnet-Bot bleibt erkennbar.
        const magnet = player.botKind === 'magnet';
        addPlayer(world, player.id, magnet ? player.name : randomBotName(world), magnet ? player.color : randomBotColor(world), true, player.botKind);
      }
      continue;
    }
    if (player.bot) think(world, player);
    moveAndMerge(world, player, dt);
  }
  resolveInteractions(world, dt);
  while (world.food.size < world.foodCount) spawnFood(world);
  for (const player of world.players.values()) player.best = Math.max(player.best, massOf(player));
}

// Räumliche Vorauswahl, danach dieselben exakten Fressregeln und dieselbe Spieler-/Zellreihenfolge.
export function resolveInteractions(world, dt) {
  const grid = new SpatialGrid(), entries = new Map(), groups = [];
  let maxRadius = 0, order = 0, hasMagnet = false;
  for (const player of world.players.values()) {
    const group = { player, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    groups.push(group);
    for (const cell of player.cells) {
      const entry = { x: cell.x, y: cell.y, cell, group, order: order++, r: radius(cell.mass), alive: true };
      entries.set(cell, entry); grid.insert(entry); maxRadius = Math.max(maxRadius, entry.r);
      group.minX = Math.min(group.minX, cell.x); group.maxX = Math.max(group.maxX, cell.x);
      group.minY = Math.min(group.minY, cell.y); group.maxY = Math.max(group.maxY, cell.y);
      if (world.time < player.magnetUntil) hasMagnet = true;
    }
  }
  const nearby = [], damping = Math.exp(-5 * dt);
  for (const [id, item] of world.food) {
    if (item.expiresAt && world.time > item.expiresAt) { world.food.delete(id); continue; }
    item.x = clamp(item.x + item.vx * dt, 10, world.size - 10);
    item.y = clamp(item.y + item.vy * dt, 10, world.size - 10);
    item.vx *= damping; item.vy *= damping;
    let target = null, nearestGap = MAGNET_RANGE, targetDistance = 0;
    if (hasMagnet) for (const entry of grid.query(item.x, item.y, maxRadius + MAGNET_RANGE, nearby)) {
      const player = entry.group.player;
      if (world.time >= player.magnetUntil || (item.owner === player.id && world.time < item.unlockAt)) continue;
      const dx = entry.x - item.x, dy = entry.y - item.y, reach = entry.r + MAGNET_RANGE;
      if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
      const d = Math.hypot(dx, dy), gap = d - entry.r;
      if (gap < nearestGap || (gap === nearestGap && (!target || entry.order > target.order))) {
        target = entry; nearestGap = gap; targetDistance = d;
      }
    }
    if (target && targetDistance > 0) {
      const pull = Math.min(1, MAGNET_PULL_SPEED * dt / targetDistance);
      item.x += (target.x - item.x) * pull; item.y += (target.y - item.y) * pull;
    }
    let eater = null;
    for (const entry of grid.query(item.x, item.y, maxRadius, nearby)) {
      const player = entry.group.player;
      if (player.botKind === 'magnet' || (item.owner === player.id && world.time < item.unlockAt) || (eater && entry.order > eater.order)) continue;
      const dx = entry.x - item.x, dy = entry.y - item.y;
      if (Math.abs(dx) <= entry.r && Math.abs(dy) <= entry.r && Math.hypot(dx, dy) < entry.r) eater = entry;
    }
    if (eater) {
      eater.cell.mass += item.mass; eater.r = radius(eater.cell.mass);
      maxRadius = Math.max(maxRadius, eater.r); world.food.delete(id);
    }
  }
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i];
    if (a.player.protectedUntil > world.time) continue;
    for (let j = i + 1; j < groups.length; j++) {
      const b = groups[j];
      if (b.player.protectedUntil > world.time || a.minX - b.maxX > maxRadius || b.minX - a.maxX > maxRadius || a.minY - b.maxY > maxRadius || b.minY - a.maxY > maxRadius) continue;
      for (const ac of [...a.player.cells]) {
        const ae = entries.get(ac);
        if (!ae.alive) continue;
        let lastOrder = -1;
        while (ae.alive) {
          const candidates = grid.query(ac.x, ac.y, maxRadius, nearby)
            .filter(entry => entry.alive && entry.group === b && entry.order > lastOrder).sort((x, y) => x.order - y.order);
          let consumed = false;
          for (const be of candidates) {
            lastOrder = be.order;
            const winner = ac.mass > be.cell.mass ? ae : be, loser = winner === ae ? be : ae;
            if (winner.group.player.botKind === 'magnet' || winner.cell.mass < loser.cell.mass * 1.2) continue;
            const reach = winner.r - loser.r * 0.4, dx = ae.x - be.x, dy = ae.y - be.y;
            if (Math.abs(dx) > reach || Math.abs(dy) > reach || Math.hypot(dx, dy) > reach) continue;
            winner.cell.mass += loser.cell.mass; winner.r = radius(winner.cell.mass);
            maxRadius = Math.max(maxRadius, winner.r); loser.alive = false;
            const wp = winner.group.player, lp = loser.group.player;
            lp.cells.splice(lp.cells.indexOf(loser.cell), 1);
            if (!lp.cells.length) {
              lp.killedBy = wp.name; lp.respawnAt = world.time + (lp.botKind === 'magnet' ? 8 : 3); lp.magnetUntil = 0;
              if (lp.botKind === 'magnet') wp.magnetUntil = world.time + MAGNET_DURATION;
              wp.kills++;
            }
            consumed = true;
            break; // Nach Wachstum erneut suchen: auch bisher ausserhalb liegende spätere Zellen können erreichbar sein.
          }
          if (!consumed) break;
        }
      }
    }
  }
}

export function snapshot(world) {
  const players = [...world.players.values()].map(player => ({
    id: player.id, name: player.name, color: player.color, bot: player.bot, botKind: player.botKind,
    magnetRemaining: player.cells.length ? Math.max(0, +(player.magnetUntil - world.time).toFixed(2)) : 0,
    cells: player.cells.map(cell => ({ id: cell.id, x: +cell.x.toFixed(1), y: +cell.y.toFixed(1), mass: +cell.mass.toFixed(1), mergeIn: Math.max(0, +(cell.mergeAt - world.time).toFixed(1)) })),
    mass: Math.round(massOf(player)), kills: player.kills, best: Math.round(player.best),
    aliveFor: Math.floor(world.time - player.bornAt), protected: player.protectedUntil > world.time,
    killedBy: player.killedBy, dashing: world.time < player.dashUntil,
    dashReadyIn: Math.max(0, +(player.dashAt + DASH_COOLDOWN - world.time).toFixed(1)),
    canSplit: player.botKind !== 'magnet' && world.time - player.splitAt >= 0.65 && player.cells.some(cell => cell.mass >= MIN_CELL_MASS * 2),
    canDash: player.botKind !== 'magnet' && player.cells.length > 0 && player.cells.every(cell => cell.mass * (1 - DASH_COST) >= MIN_CELL_MASS),
  }));
  return {
    type: 'state', time: +world.time.toFixed(2), size: world.size,
    humans: players.filter(p => !p.bot).length, bots: players.filter(p => p.bot).length,
    players, food: [...world.food.values()].map(f => [f.id, +f.x.toFixed(1), +f.y.toFixed(1), f.mass, f.color]),
    leaderboard: players.filter(p => p.cells.length).sort((a, b) => b.mass - a.mass).slice(0, 10)
      .map(({ id, name, color, bot, mass }) => ({ id, name, color, bot, mass })),
  };
}
