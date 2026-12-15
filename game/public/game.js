import { inputVector, pointerInput, chooseArena, centerOf, formatTime } from './client-core.mjs';
import { createTutorial } from './tutorial.mjs';
import { MAGNET_DURATION, MAGNET_RANGE } from './simulation.mjs';
const MAGNET_COLOR = '#77e8f2';
const $ = id => document.getElementById(id);
const canvas = $('world'), ctx = canvas.getContext('2d'), mini = $('minimap').getContext('2d');
let colors = ['#b5ed72', '#77d8e8', '#b3a0ff', '#ffb27d', '#fa91af', '#f0d96f'];
let arenas = [], selected = '', color = 0, socket = null, playerId = '', state = null, phase = 'lobby';
let width = innerWidth, height = innerHeight, camera = { x: 1500, y: 1500, zoom: 1 }, firstFrame = true;
let pointer = { x: width / 2, y: height / 2, active: false }, lastStateAt = 0, migrationTimer, toastTimer, menuOpen = false;
let tutorial = null, tutorialAccumulator = 0, localHudAt = 0, demoEnabled = false;
let renderState = null, renderCells = [], foodGroups = [], lastMiniAt = 0, rankingKey = '', arenaColor = colors[0];
function setArenaColor(value) { arenaColor = value; document.documentElement.style.setProperty('--arena', value); }
const positions = new Map(), keys = new Set();
function setPhase(value) { if (value === 'lobby' || value === 'connecting') $('manage').hidden = true; phase = value; document.body.dataset.phase = value; }
function storage(key, value) { try { if (value === undefined) return localStorage.getItem(key); localStorage.setItem(key, value); } catch {} }
$('nickname').value = storage('player-name') || '';
color = Math.max(0, Math.min(5, Number(storage('player-color')) || 0));
function toast(message) { $('toast').textContent = message; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').hidden = true, 4000); }
async function json(url, options) { const response = await fetch(url, options); const data = await response.json(); if (!response.ok) throw new Error(data.error || 'Server nicht erreichbar'); return data; }

function renderColors() {
  $('colors').replaceChildren();
  colors.forEach((hex, index) => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'color-button' + (index === color ? ' selected' : '');
    button.style.setProperty('--swatch', hex); button.setAttribute('aria-label', ['Limette', 'Lagune', 'Lavendel', 'Aprikose', 'Koralle', 'Sonne'][index]); button.setAttribute('aria-pressed', index === color);
    button.onclick = () => { color = index; storage('player-color', color); renderColors(); }; $('colors').append(button);
  });
}
function renderArenas() {
  const current = arenas.find(a => a.id === selected);
  if (!current?.online || current.players >= current.capacity) selected = chooseArena(arenas)?.id || '';
  $('arena-list').replaceChildren();
  for (const arena of arenas) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'arena-card' + (selected === arena.id ? ' selected' : '');
    button.disabled = !arena.online || arena.players >= arena.capacity; button.style.setProperty('--card-color', arena.color || colors[0]);
    button.setAttribute('aria-pressed', selected === arena.id);
    button.innerHTML = '<span class="arena-card-top"><span class="status-dot"></span><span class="card-name"></span><span class="check">✓</span></span><span class="arena-occupancy"></span><span class="arena-meta"></span><span class="arena-bar"><i></i></span>';
    button.querySelector('.card-name').textContent = arena.name;
    button.querySelector('.arena-occupancy').append(document.createTextNode(arena.online ? String(arena.players).padStart(2, '0') : '—'));
    const capacity = document.createElement('small'); capacity.textContent = arena.online ? ' / ' + arena.capacity : arena.starting ? ' startet' : ' offline'; button.querySelector('.arena-occupancy').append(capacity);
    button.querySelector('.arena-meta').textContent = arena.online ? `${arena.bots} Bots · ${arena.players >= arena.capacity ? 'Voll' : 'Beitreten'}` : arena.starting ? 'Gleich bereit …' : 'Nicht erreichbar';
    button.style.setProperty('--load', Math.max(2, arena.players / arena.capacity * 100) + '%');
    button.onclick = () => { selected = arena.id; renderArenas(); }; $('arena-list').append(button);
  }
  if (!arenas.length) { const empty = document.createElement('div'); empty.className = 'loading-card'; empty.textContent = 'Noch keine Arenas konfiguriert.'; $('arena-list').append(empty); }
  $('play').disabled = !selected;
  $('server-status').textContent = `${arenas.filter(a => a.online).length} Arenas online`;
}
async function refreshArenas() {
  const data = await json('/api/arenas'); arenas = data.arenas; manual = data.manual || null; renderManual();
  if (phase === 'lobby') renderArenas();
  return arenas;
}
function disconnect() { const previous = socket; socket = null; previous?.disconnect(); keys.clear(); pointer.active = false; }
function showLobby() {
  clearTimeout(migrationTimer); disconnect(); tutorial = null; tutorialAccumulator = 0; state = null; playerId = ''; menuOpen = false; setPhase('lobby');
  document.body.classList.remove('tutorial'); $('tutorial-panel').hidden = true; $('demo-controls').hidden = !demoEnabled;
  document.body.classList.remove('playing'); $('lobby').hidden = false; $('hud').hidden = true; $('overlay').hidden = true;
  refreshArenas().catch(error => { $('lobby-error').textContent = error.message; });
}
function connectArena(arena) {
  disconnect(); tutorial = null; document.body.classList.remove('tutorial'); $('tutorial-panel').hidden = true; $('demo-controls').hidden = !demoEnabled; clearTimeout(migrationTimer); selected = arena.id; state = null; playerId = ''; positions.clear(); firstFrame = true; menuOpen = false;
  pointer = { x: width / 2, y: height / 2, active: false }; setPhase('connecting');
  $('lobby').hidden = true; $('hud').hidden = false; $('overlay').hidden = true; document.body.classList.add('playing');
  $('arena-label').textContent = 'Verbinde mit ' + arena.name; $('mass').textContent = '—'; $('instance-label').textContent = ''; $('magnet-status').hidden = true;
  setArenaColor(arena.color || colors[0]);
  const connection = io(arena.namespace || '/', { transports: ['websocket'], reconnection: false, forceNew: true, timeout: 5000 }); socket = connection;
  connection.on('connect', () => connection.emit('join', { name: $('nickname').value.trim() || 'Gast', color }));
  connection.on('welcome', data => {
    if (socket !== connection) return;
    playerId = data.id; firstFrame = true; setPhase('playing'); $('overlay').hidden = true;
    const info = data.arena; setArenaColor(info.color);
    $('arena-label').textContent = arena.name || `Arena ${info.colorName}`; $('instance-label').textContent = `Server ${info.instanceId} · ${info.availabilityZone}`;
  });
  connection.on('state', data => {
    if (socket !== connection || !playerId || phase === 'migrating') return;
    state = data; lastStateAt = performance.now();
    const me = state.players.find(p => p.id === playerId); if (!me) return;
    updateHud(me);
    if (!me.cells.length && phase !== 'dead') showDeath(me);
  });
  connection.on('latency', stamp => { if (socket === connection) $('ping').textContent = Math.max(0, Math.round(performance.now() - stamp)) + ' ms'; });
  connection.on('game-error', data => { if (socket !== connection) return; showLobby(); $('lobby-error').textContent = data.message; });
  connection.on('shutdown', data => { if (socket === connection) migrate(data.message); });
  connection.on('disconnect', () => { if (socket === connection) migrate('Verbindung unterbrochen. Eine neue Arena wird gesucht.'); });
  connection.on('connect_error', () => { if (socket === connection) migrate('Arena nicht erreichbar. Eine neue Arena wird gesucht.'); });
}
async function migrate(message) {
  if (phase === 'migrating' || phase === 'lobby') return;
  const previous = selected; disconnect(); setPhase('migrating'); menuOpen = false;
  showDialog('Arena wird gewechselt.', message, 'VERBINDUNG WIRD WIEDERHERGESTELLT');
  $('round-stats').hidden = true; $('respawn').hidden = true;
  let attempts = 0;
  const retry = async () => {
    if (phase !== 'migrating') return;
    try {
      await refreshArenas();
      if (phase !== 'migrating') return;
      const next = chooseArena(arenas, previous);
      if (next) { toast('Arena gewechselt. Masse und Position werden neu gesetzt.'); connectArena(next); return; }
    } catch {}
    $('overlay-text').textContent = 'Noch keine Arena verfügbar. Wir versuchen es weiter. Du kannst zur Arena-Auswahl zurück.';
    migrationTimer = setTimeout(retry, Math.min(5000, 1000 + ++attempts * 500));
  };
  migrationTimer = setTimeout(retry, 1800);
}
function showDialog(title, text, eyebrow) {
  $('overlay-title').textContent = title; $('overlay-text').textContent = text; $('overlay-eyebrow').textContent = eyebrow;
  $('respawn').hidden = false; $('round-stats').hidden = false; $('global-scores').hidden = true; $('overlay').hidden = false;
}
function showDeath(me) {
  setPhase('dead'); menuOpen = false; keys.clear(); pointer.active = false;
  showDialog('Runde beendet.', `Gefressen von ${me.killedBy || 'einem Gegner'}. Du kannst neu starten.`, 'RUNDE BEENDET');
  $('best-mass').textContent = me.best; $('survived').textContent = formatTime(me.aliveFor); $('kills').textContent = me.kills;
  $('respawn').innerHTML = 'Noch eine Runde <span>↗</span>';
  if (tutorial) return;
  json('/api/highscores').then(data => {
    if (phase !== 'dead' || !data.enabled) return;
    $('global-scores').hidden = false; $('highscores').replaceChildren();
    data.scores.forEach((score, index) => { const row = document.createElement('li'); row.textContent = `${index + 1}. ${score.name} · ${score.score}`; $('highscores').append(row); });
  }).catch(() => {});
}
function menu() {
  if (!['playing', 'menu'].includes(phase)) return;
  if (menuOpen) { menuOpen = false; setPhase('playing'); $('overlay').hidden = true; return; }
  menuOpen = true; setPhase('menu'); keys.clear(); pointer.active = false; socket?.emit('input', { x: 0, y: 0 });
  showDialog('Spielmenü', tutorial ? 'Das lokale Tutorial ist pausiert.' : 'Die Arena läuft weiter. Deine Zelle bleibt im Spiel und kann gefressen werden.', tutorial ? 'LOKALES TUTORIAL' : 'LAUFENDE RUNDE');
  $('round-stats').hidden = true; $('respawn').innerHTML = 'Weiterspielen <span>↗</span>';
}
$('join-form').onsubmit = event => {
  event.preventDefault(); const arena = arenas.find(a => a.id === selected); if (!arena?.online) return;
  storage('player-name', $('nickname').value.trim()); $('lobby-error').textContent = ''; connectArena(arena);
};
$('leave').onclick = menu; $('back-lobby').onclick = showLobby;
$('respawn').onclick = () => { if (phase === 'menu') menu(); else if (tutorial) startTutorial(); else if (socket?.connected) socket.emit('join', { name: $('nickname').value.trim() || 'Gast', color }); else showLobby(); };
function startTutorial() {
  clearTimeout(migrationTimer); disconnect();
  tutorial = createTutorial({ name: $('nickname').value.trim() || 'Du', color });
  tutorialAccumulator = 0; localHudAt = 0; playerId = 'tutorial-player';
  positions.clear(); firstFrame = true; menuOpen = false;
  pointer = { x: width / 2, y: height / 2, active: false };
  state = tutorial.state(); setPhase('playing');
  document.body.classList.add('playing', 'tutorial');
  $('lobby').hidden = true; $('hud').hidden = false; $('overlay').hidden = true; $('tutorial-panel').hidden = false;
  $('demo-controls').hidden = true;
  $('arena-label').textContent = 'Tutorial'; $('instance-label').textContent = 'Simulation im Browser · Keine Arena-Verbindung';
  $('ping').textContent = 'lokal'; setArenaColor(colors[0]);
  updateHud(state.players.find(p => p.id === playerId)); updateTutorialPanel();
}
function updateTutorialPanel() {
  const info = tutorial.view();
  $('tutorial-panel').dataset.step = info.id;
  $('tutorial-counter').textContent = `Schritt ${info.number} / ${info.count}`;
  $('tutorial-title').textContent = info.title; $('tutorial-text').textContent = info.text;
  $('tutorial-progress').textContent = info.progress; $('tutorial-next').disabled = !info.complete;
  $('tutorial-next').textContent = info.number === info.count ? 'Abschliessen' : 'Weiter';
}
$('tutorial-start').onclick = startTutorial;
$('tutorial-next').onclick = () => {
  if (!tutorial || !tutorial.next()) return;
  keys.clear(); pointer.active = false;
  if (tutorial.view().finished) {
    setPhase('tutorial-complete'); $('tutorial-panel').hidden = true;
    showDialog('Tutorial abgeschlossen', 'Bewegen, Nahrung sammeln, Teilen, Masse abgeben, Dash und Fressen wurden geübt.', 'LOKALES TUTORIAL');
    $('round-stats').hidden = true; $('respawn').textContent = 'Tutorial neu starten';
    return;
  }
  state = tutorial.state(); updateHud(state.players.find(p => p.id === playerId)); updateTutorialPanel();
};
function advanceTutorial(dt) {
  if (!tutorial || phase !== 'playing') return;
  tutorialAccumulator += dt;
  let updated = false;
  while (tutorialAccumulator >= 1 / 30) { tutorial.tick(1 / 30); tutorialAccumulator -= 1 / 30; updated = true; }
  if (updated) state = tutorial.state();
  if (performance.now() >= localHudAt) {
    localHudAt = performance.now() + 60;
    updateHud(state.players.find(p => p.id === playerId)); updateTutorialPanel();
  }
}

async function bots(method) {
  const arena = arenas.find(a => a.id === selected);
  const url = arena?.namespace === '/' ? '/api/bots' : '/api/arenas/' + encodeURIComponent(selected) + '/bots';
  try { await json(url + (method === 'POST' ? '?count=50' : ''), { method }); toast(method === 'POST' ? '50 Bots sind der Arena beigetreten.' : 'Alle Bots wurden entfernt.'); }
  catch (error) { toast(error.message); }
}
// Liste aller Bots und Spieler. Zeilen bleiben bestehen, damit Klicks nicht ins Leere gehen.
const manageRows = new Map();
async function removeFromArena(player, button) {
  const arena = arenas.find(a => a.id === selected);
  const base = arena?.namespace === '/' ? '/api/players/' : '/api/arenas/' + encodeURIComponent(selected) + '/players/';
  button.disabled = true;
  try {
    await json(base + encodeURIComponent(player.id), { method: 'DELETE', headers: player.bot ? {} : { 'x-admin-key': adminKey() } });
    toast(`${player.name} wurde entfernt.`);
  } catch (error) { toast(error.message); button.disabled = false; }
}
function renderManage() {
  if ($('manage').hidden || !state || tutorial) return;
  const ids = new Set(state.players.map(p => p.id));
  for (const [id, row] of manageRows) if (!ids.has(id)) { row.item.remove(); manageRows.delete(id); }
  // Echte Spieler zuerst, danach Bots.
  for (const player of [...state.players].sort((a, b) => Number(a.bot) - Number(b.bot))) {
    let row = manageRows.get(player.id);
    if (!row) {
      const item = document.createElement('li'), name = document.createElement('span'), mass = document.createElement('span'), button = document.createElement('button');
      name.className = 'manage-name'; mass.className = 'manage-mass'; button.type = 'button'; button.textContent = 'Entfernen';
      row = { item, name, mass, button }; manageRows.set(player.id, row);
      item.append(name, mass);
      if (player.id !== playerId) item.append(button);
      if (player.bot) $('manage-list').append(item); else $('manage-list').prepend(item);
    }
    row.name.textContent = player.name + (player.id === playerId ? ' (du)' : player.bot ? ' · BOT' : '');
    row.mass.textContent = player.mass; row.button.setAttribute('aria-label', player.name + ' entfernen');
    row.button.onclick = () => { row.button.blur(); removeFromArena(player, row.button); };
  }
}
// Admin-Schlüssel: ein Wert für Lobby und Spielerliste, nur bis der Tab geschlossen wird.
const keyInputs = [$('admin-key'), $('lobby-key')];
try { for (const input of keyInputs) input.value = sessionStorage.getItem('admin-key') || ''; } catch {}
for (const input of keyInputs) input.addEventListener('input', () => {
  for (const other of keyInputs) other.value = input.value;
  try { sessionStorage.setItem('admin-key', input.value); } catch {}
});
function adminKey() { return encodeURIComponent($('lobby-key').value.trim()); }
// Manuelle Arenas in der Lobby. manual fehlt, wenn der Server das nicht anbietet.
let manual = null, manualBusy = false;
function renderManual() {
  $('arena-admin').hidden = !manual;
  if (!manual) return;
  $('create-arena').textContent = `+ Neue Arena (${manual.count}/${manual.max})`;
  $('create-arena').disabled = manualBusy || manual.count >= manual.max;
  $('remove-arena').disabled = manualBusy || manual.count === 0;
}
async function changeArenas(method) {
  if (manualBusy) return;
  manualBusy = true; renderManual();
  try {
    manual = (await json('/api/arenas', { method, headers: { 'x-admin-key': adminKey() } })).manual;
    toast(method === 'POST' ? 'Neue Arena wird gestartet. Das dauert etwa 1–2 Minuten.' : 'Eine leere Arena wird beendet.');
  } catch (error) { toast(error.message); }
  manualBusy = false; renderManual();
}
$('create-arena').onclick = () => changeArenas('POST'); $('remove-arena').onclick = () => changeArenas('DELETE');
$('lobby-key').addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });
$('manage-open').onclick = () => { $('manage-open').blur(); $('manage').hidden = !$('manage').hidden; renderManage(); };
$('manage-close').onclick = () => { $('manage').hidden = true; };
setInterval(renderManage, 500);
$('add-bots').onclick = () => bots('POST'); $('remove-bots').onclick = () => bots('DELETE');

function readInput() {
  if (phase !== 'playing') return { x: 0, y: 0 };
  const x = Number(keys.has('ArrowRight') || keys.has('KeyD')) - Number(keys.has('ArrowLeft') || keys.has('KeyA'));
  const y = Number(keys.has('ArrowDown') || keys.has('KeyS')) - Number(keys.has('ArrowUp'));
  if (x || y) return inputVector(x * 110, y * 110);
  return pointer.active ? pointerInput(pointer.x, pointer.y, camera, width, height) : { x: 0, y: 0 };
}
function action(event) {
  if (phase !== 'playing') return;
  const input = readInput();
  if (tutorial) { tutorial.input(input); tutorial.action(event); }
  else if (socket?.connected) { socket.emit('input', input); socket.emit(event); }
}
$('dash-button').onclick = () => action('dash');
canvas.addEventListener('pointermove', event => { pointer = { x: event.clientX, y: event.clientY, active: true }; });
canvas.addEventListener('pointerdown', event => { if (event.pointerType !== 'mouse') canvas.setPointerCapture(event.pointerId); pointer = { x: event.clientX, y: event.clientY, active: true }; });
canvas.addEventListener('pointerup', event => { if (event.pointerType !== 'mouse') pointer.active = false; });
canvas.addEventListener('pointercancel', () => pointer.active = false);
for (const [id, event] of [['touch-split', 'split'], ['touch-eject', 'eject'], ['touch-dash', 'dash']]) $(id).addEventListener('pointerdown', e => { e.preventDefault(); action(event); });
window.addEventListener('keydown', event => {
  if (phase === 'lobby' || event.target instanceof HTMLInputElement) return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (!event.repeat) { if (event.code === 'Space') action('split'); if (event.code === 'KeyW') action('eject'); if (event.code === 'ShiftLeft' || event.code === 'ShiftRight') action('dash'); if (event.code === 'Escape') menu(); }
  keys.add(event.code);
});
window.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); pointer.active = false; socket?.emit('input', { x: 0, y: 0 }); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { pointer.active = false; keys.clear(); socket?.emit('input', { x: 0, y: 0 }); } });
setInterval(() => {
  const input = readInput();
  if (tutorial) tutorial.input(input);
  else if (socket?.connected) socket.volatile.emit('input', input);
}, 50);
setInterval(() => { if (socket?.connected) socket.emit('latency', performance.now()); }, 2000);

function updateHud(me) {
  const magnetRemaining = me.magnetRemaining || 0;
  const hadMagnet = !$('magnet-status').hidden;
  $('magnet-status').hidden = magnetRemaining <= 0 || !me.cells.length;
  $('magnet-time').textContent = `${Math.ceil(magnetRemaining)} s`;
  $('magnet-progress').max = MAGNET_DURATION; $('magnet-progress').value = magnetRemaining;
  if (magnetRemaining > 0 && !hadMagnet) toast('Magnet aktiv! Nahrung im Umkreis wird 30 Sekunden lang angezogen.');
  $('mass').textContent = me.mass; $('cell-count').textContent = `${me.cells.length} ${me.cells.length === 1 ? 'Zelle' : 'Zellen'}`;
  $('player-count').textContent = `${state.humans} Spieler · ${state.bots} Bots`; $('protection').hidden = !me.protected || !me.cells.length;
  const localInfo = tutorial?.view();
  const dashBlocked = !me.canDash || me.dashReadyIn > 0 || phase !== 'playing' || Boolean(localInfo && (localInfo.id !== 'dash' || localInfo.complete));
  const dashLabel = me.dashReadyIn > 0 ? `Dash · ${me.dashReadyIn.toFixed(1)} s` : 'Dash · 5 %';
  $('dash-button').disabled = dashBlocked; $('dash-button').textContent = dashLabel + ' · SHIFT';
  $('touch-dash').disabled = dashBlocked; $('touch-dash').querySelector('small').textContent = me.dashReadyIn > 0 ? `${me.dashReadyIn.toFixed(1)} s` : 'Dash · 5 %';
  $('dash-status').textContent = !me.canDash ? 'Zu wenig Masse für Dash' : me.dashReadyIn > 0 ? `Dash in ${me.dashReadyIn.toFixed(1)} s` : 'Dash bereit · 5 % Masse';
  if (localInfo) {
    $('player-count').textContent = 'Nur lokal'; $('protection').hidden = true;
    $('touch-split').disabled = !me.canSplit || localInfo.id !== 'split' || localInfo.complete;
    $('touch-eject').disabled = localInfo.id !== 'eject' || localInfo.complete;
    return;
  }
  $('touch-split').disabled = !me.canSplit; $('touch-eject').disabled = false;
  const ranking = state.leaderboard.slice(0, 5), key = playerId + JSON.stringify(ranking);
  if (key !== rankingKey) {
    rankingKey = key; $('ranking').replaceChildren();
    for (const [index, player] of ranking.entries()) {
      const row = document.createElement('li'); if (player.id === playerId) row.className = 'own';
      const number = document.createElement('span'); number.className = 'rank-number'; number.textContent = String(index + 1).padStart(2, '0');
      const dot = document.createElement('span'); dot.className = 'rank-dot'; dot.style.background = colors[player.color];
      const name = document.createElement('span'); name.className = 'rank-name'; name.textContent = player.name;
      if (player.bot) { const label = document.createElement('span'); label.className = 'bot-label'; label.textContent = 'BOT'; name.append(label); }
      const score = document.createElement('span'); score.className = 'rank-score'; score.textContent = player.mass;
      row.append(number, dot, name, score); $('ranking').append(row);
    }
  }
  let ahead = 0, count = 0, beforeMe = true;
  for (const player of state.players) {
    if (!player.cells.length) continue;
    count++;
    if (player.id === playerId) beforeMe = false;
    if (player.mass > me.mass || (beforeMe && player.mass === me.mass)) ahead++;
  }
  $('own-rank').textContent = me.cells.length ? `Du · Platz ${ahead + 1} von ${count}` : 'Nicht in der Rangliste';
}
function resize() { width = innerWidth; height = innerHeight; const dpr = Math.min(devicePixelRatio || 1, 2); canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
window.addEventListener('resize', resize); resize();
function traceCell(context, x, y, r, spiky, rotation = 0) {
  context.beginPath();
  if (!spiky) { context.arc(x, y, r, 0, Math.PI * 2); return; }
  for (let i = 0; i < 24; i++) {
    const angle = rotation + i * Math.PI / 12, length = r * (i % 2 ? 0.84 : 1.15);
    const px = x + Math.cos(angle) * length, py = y + Math.sin(angle) * length;
    if (i === 0) context.moveTo(px, py); else context.lineTo(px, py);
  }
  context.closePath();
}
function prepareRenderState() {
  if (renderState === state) return;
  renderState = state; renderCells = []; foodGroups = colors.map(() => []);
  const alive = new Set();
  for (const player of state.players) for (const cell of player.cells) {
    renderCells.push({ cell, player, r: Math.sqrt(cell.mass) * 4 }); alive.add(cell.id);
  }
  renderCells.sort((a, b) => a.cell.mass - b.cell.mass);
  for (const item of state.food) foodGroups[item[4]]?.push(item);
  for (const id of positions.keys()) if (!alive.has(id)) positions.delete(id);
}
let lastFrame = performance.now();
function draw(now) {
  requestAnimationFrame(draw); const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
  if (phase === 'lobby') return;
  advanceTutorial(dt);
  ctx.fillStyle = '#101710'; ctx.fillRect(0, 0, width, height);
  if (!state) { ctx.fillStyle = '#a6bc98'; ctx.font = '13px system-ui'; ctx.textAlign = 'center'; ctx.fillText('Verbindung wird hergestellt …', width / 2, height / 2); return; }
  prepareRenderState();
  const me = state.players.find(p => p.id === playerId), center = centerOf(me?.cells || []);
  if (center) {
    const zoom = Math.max(0.28, Math.min(tutorial && width < 760 ? 0.8 : 1, 1 / Math.pow(Math.max(center.mass, 64) / 64, 0.22)));
    const ease = firstFrame ? 1 : 1 - Math.exp(-7 * dt);
    camera.x += (center.x - camera.x) * ease; camera.y += (center.y - camera.y) * ease; camera.zoom += (zoom - camera.zoom) * ease; firstFrame = false;
  }
  ctx.save(); ctx.translate(width / 2, height / 2); ctx.scale(camera.zoom, camera.zoom); ctx.translate(-camera.x, -camera.y);
  const left = camera.x - width / (2 * camera.zoom), top = camera.y - height / (2 * camera.zoom), right = left + width / camera.zoom, bottom = top + height / camera.zoom;
  ctx.fillStyle = '#182017'; ctx.fillRect(0, 0, state.size, state.size);
  ctx.strokeStyle = arenaColor + '16'; ctx.lineWidth = 1 / camera.zoom; ctx.beginPath();
  for (let x = Math.max(0, Math.floor(left / 60) * 60); x < Math.min(right, state.size); x += 60) { ctx.moveTo(x, Math.max(0, top)); ctx.lineTo(x, Math.min(bottom, state.size)); }
  for (let y = Math.max(0, Math.floor(top / 60) * 60); y < Math.min(bottom, state.size); y += 60) { ctx.moveTo(Math.max(0, left), y); ctx.lineTo(Math.min(right, state.size), y); }
  ctx.stroke(); ctx.strokeStyle = arenaColor + '99'; ctx.lineWidth = 3; ctx.strokeRect(0, 0, state.size, state.size);
  // Futter farbweise bündeln statt pro Punkt einen teuren Schatten zu zeichnen.
  colors.forEach((hex, colorIndex) => {
    ctx.fillStyle = hex; ctx.beginPath();
    for (const [, x, y, mass] of foodGroups[colorIndex]) {
      if (x < left - 10 || x > right + 10 || y < top - 10 || y > bottom + 10) continue;
      const r = mass > 2 ? 8 : 3.8; ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  });
  const marker = tutorial?.view().marker;
  if (marker && !tutorial.view().complete) {
    ctx.beginPath(); ctx.arc(marker.x, marker.y, 35, 0, Math.PI * 2);
    ctx.strokeStyle = '#d4ffb4'; ctx.lineWidth = 2 / camera.zoom; ctx.setLineDash([5, 5]); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = '11px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#d4ffb4';
    ctx.fillText('Ziel', marker.x, marker.y - 45);
  }
  const smooth = 1 - Math.exp(-15 * dt), protectionAlpha = 0.72 + Math.sin(now / 180) * 0.12;
  for (const { cell, player, r } of renderCells) {
    const spiky = player.botKind === 'magnet', hex = spiky ? MAGNET_COLOR : colors[player.color];
    const position = positions.get(cell.id) || { x: cell.x, y: cell.y, r };
    position.x += (cell.x - position.x) * smooth; position.y += (cell.y - position.y) * smooth; position.r += (r - position.r) * smooth; positions.set(cell.id, position);
    const hasMagnet = player.magnetRemaining > 0;
    const visibleRadius = position.r + (hasMagnet ? MAGNET_RANGE : spiky ? r * 0.15 : 0);
    if (position.x + visibleRadius < left || position.x - visibleRadius > right || position.y + visibleRadius < top || position.y - visibleRadius > bottom) continue;
    const own = player.id === playerId;
    if (hasMagnet) {
      const reach = position.r + MAGNET_RANGE;
      // Flache Aura statt neuer grosser Radialverläufe pro Teilzelle und Frame.
      ctx.beginPath(); ctx.arc(position.x, position.y, reach, 0, Math.PI * 2); ctx.fillStyle = MAGNET_COLOR + '08'; ctx.fill();
      ctx.strokeStyle = MAGNET_COLOR + (own ? '88' : '44'); ctx.lineWidth = 1.5 / camera.zoom;
      ctx.setLineDash([8, 12]); ctx.lineDashOffset = -now / 100; ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
    }
    if (player.dashing) { ctx.beginPath(); ctx.moveTo(position.x, position.y); ctx.lineTo(position.x - (cell.x - position.x) * 3, position.y - (cell.y - position.y) * 3); ctx.lineWidth = position.r * 1.5; ctx.strokeStyle = hex + '55'; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt'; }
    ctx.globalAlpha = player.protected ? protectionAlpha : 1;
    traceCell(ctx, position.x, position.y, position.r, spiky, now / 12000); ctx.fillStyle = hex; ctx.fill();
    ctx.strokeStyle = spiky || hasMagnet ? '#d6fcff' : own ? '#edfddad0' : '#10181035'; ctx.lineWidth = own || spiky ? 3 / camera.zoom : 4; ctx.stroke();
    if (player.protected) { ctx.beginPath(); ctx.setLineDash([6, 5]); ctx.arc(position.x, position.y, position.r + 7, 0, Math.PI * 2); ctx.lineWidth = 1.3 / camera.zoom; ctx.strokeStyle = hex; ctx.stroke(); ctx.setLineDash([]); }
    ctx.globalAlpha = 1;
    if (r * camera.zoom >= 10) {
      ctx.fillStyle = '#182514'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `600 ${Math.max(11, Math.min(25, r * 0.32))}px system-ui`; ctx.fillText(player.name, position.x, position.y - r * 0.08, r * 1.6);
      if (r > 24 || spiky) { ctx.globalAlpha = 0.6; ctx.font = `${Math.max(8, r * 0.17)}px system-ui`; ctx.fillText(spiky ? 'BOT · 30 s' : player.bot ? 'BOT' : Math.round(cell.mass), position.x, position.y + r * 0.32, r * 1.7); ctx.globalAlpha = 1; }
    }
  }
  ctx.restore();
  if (now - lastMiniAt >= 100) { lastMiniAt = now; drawMinimap(left, top, right, bottom); }
  if (!tutorial && performance.now() - lastStateAt > 4000 && phase === 'playing') migrate('Der Arena-Server antwortet nicht mehr.');
}
function drawMinimap(left, top, right, bottom) {
  mini.clearRect(0, 0, 150, 150); mini.fillStyle = '#263322'; mini.fillRect(0, 0, 150, 150);
  for (const player of state.players) for (const cell of player.cells) {
    const spiky = player.botKind === 'magnet';
    mini.fillStyle = player.id === playerId ? '#e5ffd0' : spiky ? MAGNET_COLOR : colors[player.color] + '88';
    traceCell(mini, cell.x / state.size * 150, cell.y / state.size * 150, player.id === playerId || spiky ? 4 : 2, spiky); mini.fill();
  }
  mini.strokeStyle = '#b5ed7244'; mini.lineWidth = 1; mini.strokeRect(Math.max(0, left) / state.size * 150, Math.max(0, top) / state.size * 150, (Math.min(state.size, right) - Math.max(0, left)) / state.size * 150, (Math.min(state.size, bottom) - Math.max(0, top)) / state.size * 150);
}
setPhase('lobby'); renderColors(); requestAnimationFrame(draw);
json('/api/config').then(config => { document.title = config.title + ' · Multiplayer'; document.querySelectorAll('[data-title]').forEach(el => el.textContent = config.title); colors = config.colors; demoEnabled = config.demoControls; $('demo-controls').hidden = !demoEnabled || Boolean(tutorial); renderColors(); }).catch(error => $('lobby-error').textContent = error.message);
refreshArenas().catch(error => { $('server-status').textContent = 'Verbindung fehlt'; $('lobby-error').textContent = error.message; });
setInterval(() => { if (phase === 'lobby') refreshArenas().catch(() => { $('server-status').textContent = 'Verbindung fehlt'; }); }, 5000);
