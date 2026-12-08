// Absichtlich langsame Referenz der bisherigen Fressregeln (vor räumlicher Optimierung).
// Unabhängige All-Pairs-Suche hält Prioritäten, Wachstum und Spezialeffekte überprüfbar.
import { radius, MAGNET_RANGE, MAGNET_DURATION } from '../../public/simulation.mjs';
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
export function referenceInteractions(world, dt) {
  const magnets = [...world.players.values()].filter(p => p.cells.length && world.time < p.magnetUntil);
  for (const [id, item] of world.food) {
    if (item.expiresAt && world.time > item.expiresAt) { world.food.delete(id); continue; }
    item.x = clamp(item.x + item.vx * dt, 10, world.size - 10);
    item.y = clamp(item.y + item.vy * dt, 10, world.size - 10);
    item.vx *= Math.exp(-5 * dt); item.vy *= Math.exp(-5 * dt);
    let target = null, nearestGap = MAGNET_RANGE, targetDistance = 0;
    for (const player of magnets) {
      if (item.owner === player.id && world.time < item.unlockAt) continue;
      for (const cell of player.cells) {
        const d = distance(cell, item), gap = d - radius(cell.mass);
        if (gap <= nearestGap) { target = cell; nearestGap = gap; targetDistance = d; }
      }
    }
    if (target && targetDistance > 0) {
      const pull = Math.min(1, 320 * dt / targetDistance);
      item.x += (target.x - item.x) * pull; item.y += (target.y - item.y) * pull;
    }
    let eaten = false;
    for (const player of world.players.values()) {
      if (player.botKind === 'magnet' || (item.owner === player.id && world.time < item.unlockAt)) continue;
      for (const cell of player.cells) {
        if (distance(cell, item) < radius(cell.mass)) {
          cell.mass += item.mass; world.food.delete(id); eaten = true; break;
        }
      }
      if (eaten) break;
    }
  }
  const players = [...world.players.values()];
  for (let i = 0; i < players.length; i++) {
    const a = players[i];
    if (a.protectedUntil > world.time) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j];
      if (b.protectedUntil > world.time) continue;
      for (const ac of [...a.cells]) {
        if (!a.cells.includes(ac)) continue;
        for (const bc of [...b.cells]) {
          if (!a.cells.includes(ac)) break;
          const eater = ac.mass > bc.mass ? ac : bc, prey = eater === ac ? bc : ac;
          if (eater.mass < prey.mass * 1.2 || distance(eater, prey) > radius(eater.mass) - radius(prey.mass) * 0.4) continue;
          const winner = eater === ac ? a : b, loser = winner === a ? b : a;
          if (winner.botKind === 'magnet') continue;
          eater.mass += prey.mass; loser.cells.splice(loser.cells.indexOf(prey), 1);
          if (!loser.cells.length) {
            loser.killedBy = winner.name; loser.respawnAt = world.time + (loser.botKind === 'magnet' ? 8 : 3); loser.magnetUntil = 0;
            if (loser.botKind === 'magnet') winner.magnetUntil = world.time + MAGNET_DURATION;
            winner.kills++;
          }
        }
      }
    }
  }
}
