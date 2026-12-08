// Temporärer räumlicher Index für einen Simulationsschritt. Einträge liegen in genau einem Bucket.
export class SpatialGrid {
  constructor(cellSize = 128) {
    this.cellSize = cellSize;
    this.rows = new Map();
  }
  insert(item) {
    const x = Math.floor(item.x / this.cellSize), y = Math.floor(item.y / this.cellSize);
    let row = this.rows.get(y);
    if (!row) this.rows.set(y, row = new Map());
    let bucket = row.get(x);
    if (!bucket) row.set(x, bucket = []);
    bucket.push(item);
  }
  query(x, y, range, result = []) {
    result.length = 0;
    const left = Math.floor((x - range) / this.cellSize), right = Math.floor((x + range) / this.cellSize);
    const top = Math.floor((y - range) / this.cellSize), bottom = Math.floor((y + range) / this.cellSize);
    for (let cy = top; cy <= bottom; cy++) {
      const row = this.rows.get(cy);
      if (!row) continue;
      for (let cx = left; cx <= right; cx++) {
        const bucket = row.get(cx);
        if (bucket) for (const item of bucket) result.push(item);
      }
    }
    return result;
  }
}
