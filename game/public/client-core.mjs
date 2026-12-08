export function inputVector(dx, dy, scale = 110) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { x: 0, y: 0 };
  const length = Math.hypot(dx, dy);
  if (length < 6) return { x: 0, y: 0 };
  const divisor = Math.max(scale, length);
  return { x: dx / divisor, y: dy / divisor };
}
// Inverse derselben Kamera-Transformation, die das Canvas zum Zeichnen verwendet.
export function pointerInput(x, y, camera, width, height) {
  if (![x, y, camera.x, camera.y, camera.zoom, width, height].every(Number.isFinite) || camera.zoom <= 0) return { x: 0, y: 0 };
  return { target: { x: camera.x + (x - width / 2) / camera.zoom, y: camera.y + (y - height / 2) / camera.zoom } };
}
export function chooseArena(arenas, previousId = '') {
  const available = arenas.filter(a => a.online && !a.draining && a.players < a.capacity);
  return available.find(a => a.id !== previousId) || available[0] || null;
}
export function centerOf(cells) {
  if (!cells.length) return null;
  const mass = cells.reduce((sum, cell) => sum + cell.mass, 0);
  return { x: cells.reduce((sum, cell) => sum + cell.x * cell.mass, 0) / mass, y: cells.reduce((sum, cell) => sum + cell.y * cell.mass, 0) / mass, mass };
}
export function formatTime(seconds) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
