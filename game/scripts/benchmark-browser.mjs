// Reproduzierbare Browser-Last-Fixture; keine regulär erspielten Punkte, kein persönliches Browserprofil.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createGameServer } from '../server/app.mjs';
import { addPlayer } from '../public/simulation.mjs';
const server = await createGameServer({ metadata: { instanceId: 'local-performance', availabilityZone: 'local' }, foodCount: 900, botCount: 0, magnetBotCount: 0 });
let browser;
try {
  await server.listen(0, '127.0.0.1');
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : { channel: 'chrome' }) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  if (process.env.BENCH_CLIENT) {
    const body = await readFile(process.env.BENCH_CLIENT, 'utf8');
    await page.route('**/game.js', route => route.fulfill({ contentType: 'text/javascript', body }));
  }
  await page.goto(`http://127.0.0.1:${server.http.address().port}`);
  await page.locator('.arena-card').waitFor();
  await page.locator('#nickname').fill('Performance'); await page.locator('#play').click();
  await page.waitForFunction(() => document.body.dataset.phase === 'playing');
  const me = [...server.world.players.values()].find(p => p.name === 'Performance');
  server.world.size = 6000;
  for (let i = 0; i < 8; i++) {
    const player = i === 0 ? me : addPlayer(server.world, `load-${i}`, `Last ${i}`, i % 6);
    const baseX = i === 0 ? 2400 : 900 + i % 4 * 1100, baseY = i === 0 ? 2400 : 1200 + Math.floor(i / 4) * 1800;
    player.cells = Array.from({ length: 128 }, (_, j) => ({ id: ++server.world.serial,
      x: baseX + j % 12 * 38, y: baseY + Math.floor(j / 12) * 38,
      mass: 20, vx: 0, vy: 0, mergeAt: 1000 }));
    player.protectedUntil = 1000;
  }
  await page.waitForFunction(() => document.querySelector('#cell-count').textContent === '128 Zellen');
  const cdp = await page.context().newCDPSession(page); await cdp.send('Performance.enable');
  const results = [];
  for (const magnet of [false, true]) {
    me.magnetUntil = magnet ? server.world.time + 30 : 0;
    await page.waitForTimeout(700);
    if (magnet) assert.equal(await page.locator('#magnet-status').isVisible(), true);
    const before = await cdp.send('Performance.getMetrics');
    const frames = await page.evaluate(() => new Promise(resolve => {
      const times = [], start = performance.now(); let previous = start;
      function frame(now) {
        times.push(now - previous); previous = now;
        if (now - start < 2000) requestAnimationFrame(frame); else resolve(times);
      }
      requestAnimationFrame(frame);
    }));
    const after = await cdp.send('Performance.getMetrics');
    const metric = (data, name) => data.metrics.find(m => m.name === name).value;
    const elapsed = metric(after, 'Timestamp') - metric(before, 'Timestamp');
    frames.sort((a, b) => a - b);
    results.push({ scenario: magnet ? '1024 Zellen + Magnet' : '1024 Zellen',
      'Frames/s': +(frames.length / elapsed).toFixed(1),
      'Frame p95 ms': +frames[Math.floor(frames.length * 0.95)].toFixed(1),
      'Browser Task-CPU %': +((metric(after, 'TaskDuration') - metric(before, 'TaskDuration')) / elapsed * 100).toFixed(1) });
  }
  assert.deepEqual(errors, [], 'Keine Browser-Laufzeitfehler unter Last');
  assert.equal(me.cells.length, 128, 'Die Optimierung darf die Zellzahl nicht begrenzen');
  console.table(results);
} finally {
  await browser?.close(); await server.close();
}
