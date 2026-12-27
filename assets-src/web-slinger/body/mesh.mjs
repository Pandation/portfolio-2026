// Outils de maillage. Le corps n'est décrit que d'un côté (x ≥ 0) : les sommets
// de l'axe (x = 0) sont traités comme si l'autre moitié existait, sans couture.
import { add, cross, mul, norm, sub } from "./vec.mjs";

const onAxis = (p) => p[0] === 0;

export function topology(quads, count) {
  const edges = new Map();
  const neighbours = Array.from({ length: count }, () => []);
  for (const q of quads) {
    q.forEach((a, j) => {
      const b = q[(j + 1) % q.length];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (edges.has(key)) return;
      edges.set(key, [a, b]);
      neighbours[a].push(b);
      neighbours[b].push(a);
    });
  }
  return { edges: [...edges.values()], neighbours };
}

function average(points, i, neighbours) {
  let sum = [0, 0, 0];
  let total = 0;
  const axis = onAxis(points[i]);
  for (const n of neighbours[i]) {
    const w = axis && !onAxis(points[n]) ? 2 : 1;
    sum = add(sum, mul(points[n], w));
    total += w;
  }
  const v = mul(sum, 1 / total);
  return axis ? [0, v[1], v[2]] : v;
}

// `factors` : alterner +/− lisse sans faire maigrir (Taubin).
export function soften(points, neighbours, amount, factors) {
  let now = points;
  for (const f of factors) {
    now = now.map((p, i) => {
      const k = neighbours[i].length > 2 ? f * amount(p, i) : 0;
      return k ? add(p, mul(sub(average(now, i, neighbours), p), k)) : p;
    });
  }
  return now;
}

// Subdivision de Catmull-Clark (positions et poids de skinning).
export function subdivide(quads, points, skins) {
  const pts = [];
  const weights = [];
  const push = (p, w) => (pts.push(p), weights.push(w), pts.length - 1);
  const mean = (list) => mul(list.reduce(add, [0, 0, 0]), 1 / list.length);
  const blend = (list) => {
    const m = new Map();
    for (const w of list) for (const [b, x] of w) m.set(b, (m.get(b) ?? 0) + x / list.length);
    return m;
  };
  const flat = (p) => [0, p[1], p[2]];
  const faces = quads.map((q) => mean(q.map((i) => points[i])));
  const edges = new Map();
  const around = new Map();
  quads.forEach((q, f) =>
    q.forEach((a, j) => {
      const b = q[(j + 1) % 4];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      let e = edges.get(key);
      if (!e) {
        edges.set(key, (e = { a, b, faces: [] }));
        for (const v of [a, b]) (around.get(v) ?? around.set(v, { faces: new Set(), edges: [] }).get(v)).edges.push(e);
      }
      e.faces.push(f);
      for (const v of [a, b]) around.get(v).faces.add(f);
    }),
  );
  const axisEdge = (e) => onAxis(points[e.a]) && onAxis(points[e.b]);
  const ids = new Map();
  for (const [v, { faces: fs, edges: es }] of around) {
    const p = points[v];
    const border = es.filter((e) => e.faces.length === 1 && !axisEdge(e));
    let q;
    if (border.length) q = mean([p, p, p, ...border.map((e) => points[e.a === v ? e.b : e.a])]);
    else {
      const all = onAxis(p) ? es.flatMap((e) => (axisEdge(e) ? [e] : [e, e])) : es;
      const F = mean([...fs].map((f) => faces[f]));
      const R = mean(all.map((e) => mean([points[e.a], points[e.b]])));
      const n = all.length;
      q = mul(add(add(F, mul(R, 2)), mul(p, n - 3)), 1 / n);
    }
    ids.set(v, push(onAxis(p) ? flat(q) : q, skins[v]));
  }
  for (const e of edges.values()) {
    const ends = [points[e.a], points[e.b]];
    const w = blend([skins[e.a], skins[e.b]]);
    if (axisEdge(e)) e.id = push(flat(mean([...ends, faces[e.faces[0]], faces[e.faces[0]]])), w);
    else e.id = push(mean(e.faces.length === 2 ? [...ends, ...e.faces.map((f) => faces[f])] : ends), w);
  }
  const out = [];
  quads.forEach((q, f) => {
    const c = push(faces[f], blend(q.map((i) => skins[i])));
    const edge = (x, y) => edges.get(x < y ? `${x}_${y}` : `${y}_${x}`).id;
    q.forEach((a, j) => out.push([ids.get(a), edge(a, q[(j + 1) % 4]), c, edge(q[(j + 3) % 4], a)]));
  });
  return { points: pts, skins: weights, quads: out };
}

export function normals(points, faces) {
  const out = points.map(() => [0, 0, 0]);
  for (const f of faces) {
    for (let k = 2; k < f.length; k++) {
      const n = cross(sub(points[f[k - 1]], points[f[0]]), sub(points[f[k]], points[f[0]]));
      for (const i of [f[0], f[k - 1], f[k]]) out[i] = add(out[i], n);
    }
  }
  return out.map((n, i) => norm(onAxis(points[i]) ? [0, n[1], n[2]] : n));
}

// Surface d'un champ de distance signée (« surface nets »), en quadrilatères.
export function polygonize(sdf, min, max, cell) {
  const [nx, ny, nz] = [0, 1, 2].map((a) => Math.ceil((max[a] - min[a]) / cell) + 1);
  const at = (x, y, z) => x + nx * (y + ny * z);
  const pos = (x, y, z) => [min[0] + x * cell, min[1] + y * cell, min[2] + z * cell];
  const field = new Float32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) field[at(x, y, z)] = sdf(...pos(x, y, z));
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const points = [];
  const quads = [];
  const ids = new Int32Array(field.length).fill(-1);
  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++) {
      for (let x = 0; x < nx - 1; x++) {
        const c = Array.from({ length: 8 }, (_, k) => field[at(x + (k & 1), y + ((k >> 1) & 1), z + (k >> 2))]);
        const inside = c.filter((v) => v < 0).length;
        if (!inside || inside === 8) continue;
        const sum = [0, 0, 0];
        let n = 0;
        for (const [a, b] of EDGES) {
          if (c[a] < 0 === c[b] < 0) continue;
          const t = c[a] / (c[a] - c[b]);
          for (let k = 0; k < 3; k++) sum[k] += ((a >> k) & 1) + (((b >> k) & 1) - ((a >> k) & 1)) * t;
          n++;
        }
        ids[at(x, y, z)] = points.push(pos(x + sum[0] / n, y + sum[1] / n, z + sum[2] / n)) - 1;
        const p = [x, y, z];
        for (let a = 0; a < 3; a++) {
          const j = (a + 1) % 3;
          const k = (a + 2) % 3;
          if (!p[j] || !p[k] || c[0] < 0 === c[1 << a] < 0) continue;
          const off = (dj, dk) => {
            const q = [x, y, z];
            q[j] -= dj;
            q[k] -= dk;
            return ids[at(...q)];
          };
          const q = [off(0, 0), off(1, 0), off(1, 1), off(0, 1)];
          quads.push(c[0] < 0 ? q : q.reverse());
        }
      }
    }
  }
  return { points, quads };
}
