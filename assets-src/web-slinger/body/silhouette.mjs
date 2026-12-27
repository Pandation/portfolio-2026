// Silhouette de l'image de référence, ligne par ligne, repliée sur l'axe de
// symétrie : pour chaque ligne, les intervalles [dx début, dx fin] occupés.
import sharp from "sharp";
import { SIZE } from "./camera.mjs";

export async function readImage(file) {
  const { data, info } = await sharp(file).flatten({ background: "#fff" }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const L = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < L.length; i++) L[i] = data[i * info.channels];
  // Fond : tout ce qui est blanc pur et relié au bord.
  const outside = new Uint8Array(SIZE * SIZE);
  const queue = [];
  for (let i = 0; i < SIZE; i++) queue.push(i, (SIZE - 1) * SIZE + i, i * SIZE, i * SIZE + SIZE - 1);
  while (queue.length) {
    const i = queue.pop();
    if (outside[i] || L[i] < 249) continue;
    outside[i] = 1;
    const x = i % SIZE;
    if (x) queue.push(i - 1);
    if (x < SIZE - 1) queue.push(i + 1);
    if (i >= SIZE) queue.push(i - SIZE);
    if (i < SIZE * (SIZE - 1)) queue.push(i + SIZE);
  }
  return { L, outside };
}

export function silhouetteRows({ outside }) {
  const half = (y, sign) => {
    const runs = [];
    let start = -1;
    for (let d = 0; d <= 300; d++) {
      const x = sign > 0 ? 512 + d : 511 - d;
      const inside = d < 300 && !outside[y * SIZE + x];
      if (inside && start < 0) start = d;
      if (!inside && start >= 0) {
        if (d - start > 3) runs.push([start, d]);
        start = -1;
      }
    }
    return runs;
  };
  return Array.from({ length: SIZE }, (_, y) => {
    const a = half(y, 1);
    const b = half(y, -1);
    if (a.length !== b.length) return a.length > b.length ? b : a;
    return a.map((r, i) => [(r[0] + b[i][0]) / 2, (r[1] + b[i][1]) / 2]);
  });
}
