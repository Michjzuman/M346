// Deterministische Last-Fixtures, keine echten Spielrunden. Zeitwerte sind keine AWS-Kapazitätsgarantie.
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
const engine = await import(process.env.BENCH_ENGINE ? pathToFileURL(process.env.BENCH_ENGINE).href : '../public/simulation.mjs');
const scenarios = [
  { name: 'Normal', players: 8, cells: 1, bots: 6, food: 900 },
  { name: 'Viele Teilzellen', players: 8, cells: 64, bots: 6, food: 900 },
  { name: 'Grosse Runde', players: 24, cells: 128, bots: 6, food: 1800 },
  { name: 'Bot-Demo', players: 2, cells: 16, bots: 100, food: 900 },
];
const results = [];
for (const scenario of scenarios) {
  const world = engine.createWorld({ size: 6000, foodCount: scenario.food, botCount: scenario.bots, magnetBotCount: 1, seed: 42 });
  for (let i = 0; i < scenario.players; i++) {
    const player = engine.addPlayer(world, 'load-' + i, 'Last ' + i);
    const baseX = 500 + i % 5 * 1050, baseY = 500 + Math.floor(i / 5) * 1050;
    player.cells = Array.from({ length: scenario.cells }, (_, j) => ({ id: ++world.serial,
      x: baseX + j % 12 * 38, y: baseY + Math.floor(j / 12) * 38,
      mass: 20, vx: 0, vy: 0, mergeAt: 1000 }));
    player.protectedUntil = 0;
    if (i % 3 === 0) player.magnetUntil = 1000;
    engine.setInput(world, player.id, { target: { x: baseX + 200, y: baseY + 200 } });
  }
  for (let i = 0; i < 30; i++) engine.step(world, 1 / 30);
  const times = [];
  for (let i = 0; i < 150; i++) {
    const start = performance.now(); engine.step(world, 1 / 30); times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  let bytes = 0;
  const start = performance.now();
  for (let i = 0; i < 30; i++) bytes = Buffer.byteLength(JSON.stringify(engine.snapshot(world)));
  results.push({ scenario: scenario.name, cells: [...world.players.values()].reduce((n, p) => n + p.cells.length, 0),
    'tick median ms': +times[75].toFixed(2), 'tick p95 ms': +times[142].toFixed(2),
    'snapshot+JSON ms': +((performance.now() - start) / 30).toFixed(2), 'full state KB': +(bytes / 1024).toFixed(1) });
}
console.table(results);
if (process.env.BENCH_JSON) console.log(JSON.stringify(results));
