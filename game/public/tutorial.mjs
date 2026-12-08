import { createWorld, addPlayer, setInput, step, snapshot, splitPlayer, ejectMass, dashPlayer, MIN_CELL_MASS } from './simulation.mjs';

const STEPS = [
  { id: 'movement', title: 'Bewegen', text: 'Bewege die Zelle zum markierten Kreis. Maus oder Touch geben die Richtung vor; alternativ funktionieren die Pfeiltasten.' },
  { id: 'food', title: 'Nahrung sammeln', text: 'Sammle alle 12 Nahrungspunkte. Jeder Punkt erhöht deine Masse.' },
  { id: 'split', title: 'Zelle teilen', text: `Drücke die Leertaste oder den Teilen-Button. Ab ${MIN_CELL_MASS * 2} Masse wird eine Zelle halbiert; jede Teilzelle behält mindestens ${MIN_CELL_MASS} Masse. Es gibt kein festes Zellenlimit. Nach 12 Sekunden können sie wieder verschmelzen.` },
  { id: 'eject', title: 'Masse abgeben', text: 'Drücke W oder den Abgeben-Button. Jede ausreichend grosse Zelle gibt Masse als Nahrung ab.' },
  { id: 'dash', title: 'Dash verwenden', text: 'Richte die Bewegung aus und drücke Shift oder den Dash-Button. Der Dash kostet 5 % deiner aktuellen Masse und hat 3 Sekunden Abklingzeit.' },
  { id: 'eat', title: 'Kleinere Gegner fressen', text: 'In dieser Übung steuerst du wieder eine Zelle. Bewege dich über den markierten Übungsgegner. Eine Zelle braucht mindestens 20 % mehr Masse als ihr Gegner. Grössere Gegner solltest du meiden.' },
];
const centerOf = player => {
  const mass = player.cells.reduce((sum, cell) => sum + cell.mass, 0);
  return { x: player.cells.reduce((sum, cell) => sum + cell.x * cell.mass, 0) / mass, y: player.cells.reduce((sum, cell) => sum + cell.y * cell.mass, 0) / mass };
};

// Keine Sockets, Fetches, Timer oder Cloud-Dienste. Der Aufrufer steuert Zeit und Eingaben.
export function createTutorial({ name = 'Du', color = 0 } = {}) {
  const world = createWorld({ size: 1800, foodCount: 0, botCount: 0, magnetBotCount: 0, seed: 42 });
  const player = addPlayer(world, 'tutorial-player', name, color);
  Object.assign(player.cells[0], { x: 800, y: 900 });
  player.protectedUntil = 0;
  let index = 0, complete = false, finished = false, performed = false, dashStart = null;
  let marker = { x: 980, y: 900 };
  function setup() {
    complete = false; performed = false; dashStart = null;
    world.food.clear(); setInput(world, player.id, { x: 0, y: 0 });
    for (const cell of player.cells) { cell.vx = 0; cell.vy = 0; }
    const center = centerOf(player);
    marker = null;
    if (STEPS[index].id === 'food') {
      for (let column = 0; column < 4; column++) for (let row = 0; row < 3; row++) {
        const item = { id: ++world.serial, x: center.x + 65 + column * 30, y: center.y + (row - 1) * 25, mass: 2, color: column % 6, vx: 0, vy: 0 };
        world.food.set(item.id, item);
      }
    }
    if (STEPS[index].id === 'dash') { player.dashAt = -Infinity; marker = { x: center.x + 180, y: center.y }; }
    if (STEPS[index].id === 'eat') {
      // Eigene Übungsszene mit einer Zelle: Die Gesamtmasse bleibt erhalten.
      const mass = player.cells.reduce((sum, cell) => sum + cell.mass, 0);
      player.cells = [{ id: ++world.serial, x: center.x, y: center.y, mass, vx: 0, vy: 0, mergeAt: 0 }];
      const target = addPlayer(world, 'tutorial-target', 'Übungsgegner', 2);
      target.protectedUntil = 0;
      Object.assign(target.cells[0], { x: center.x + 140, y: center.y, mass: 20 });
      marker = { x: target.cells[0].x, y: target.cells[0].y };
    }
  }
  return {
    world,
    input(direction) { if (!complete && !finished) setInput(world, player.id, direction); },
    action(type) {
      if (complete || finished || STEPS[index].id !== type) return false;
      const handler = { split: splitPlayer, eject: ejectMass, dash: dashPlayer }[type];
      if (!handler) return false;
      const origin = centerOf(player);
      const success = handler(world, player.id);
      if (success) { performed = true; if (type === 'dash') dashStart = origin; }
      return success;
    },
    tick(dt, paused = false) {
      if (paused || complete || finished) return;
      step(world, dt);
      const current = STEPS[index].id, center = centerOf(player);
      if (current === 'movement') complete = Math.hypot(center.x - marker.x, center.y - marker.y) < 35;
      if (current === 'food') complete = world.food.size === 0;
      if (current === 'split' || current === 'eject') complete = performed;
      if (current === 'dash') complete = performed && Math.hypot(center.x - dashStart.x, center.y - dashStart.y) > 80;
      if (current === 'eat') complete = world.players.get('tutorial-target').cells.length === 0;
    },
    next() {
      if (!complete || finished) return false;
      if (++index === STEPS.length) { finished = true; return true; }
      setup(); return true;
    },
    state() { return snapshot(world); },
    view() {
      const info = STEPS[Math.min(index, STEPS.length - 1)];
      let target = marker;
      if (info.id === 'food' && world.food.size) {
        const center = centerOf(player);
        target = [...world.food.values()].sort((a, b) => Math.hypot(a.x - center.x, a.y - center.y) - Math.hypot(b.x - center.x, b.y - center.y))[0];
      }
      return { ...info, number: Math.min(index + 1, STEPS.length), count: STEPS.length, complete, finished, marker: target ? { x: target.x, y: target.y } : null,
        progress: info.id === 'food' ? `${12 - world.food.size} / 12` : complete ? 'Erledigt' : 'Offen' };
    },
  };
}
