// Ajuste la silhouette du corps à celle de l'image, ligne par ligne. Chaque
// ligne de pixels donne les bords voulus (buste, bras, jambes) ; les sommets
// sont déplacés dans le plan de l'image, et l'épaisseur suit la largeur.
import { pixel, project, SIZE } from "./camera.mjs";
import { clamp, lerp, smooth } from "./vec.mjs";

const NECK = 150; // au-dessus : caché dans le masque
const ARMPIT = 318;
const SPLIT = [232, 256]; // entre ces lignes, l'épaule se sépare en bras et buste
const SEAM = 102; // écart à l'axe de la limite bras / buste au-dessus de l'aisselle
const CROTCH = 546;
const HAND = 494;

const gaussian = (values, sigma) => {
  if (!sigma) return values;
  const r = Math.ceil(sigma * 2.5);
  return values.map((_, y) => {
    let sum = 0;
    let total = 0;
    for (let k = -r; k <= r; k++) {
      const v = values[y + k];
      if (v == null || Number.isNaN(v)) continue;
      const w = Math.exp(-(k * k) / (2 * sigma * sigma));
      sum += v * w;
      total += w;
    }
    return total ? sum / total : NaN;
  });
};
// Prolonge les trous par la valeur connue la plus proche.
const fill = (values) => {
  const out = values.slice();
  let last = NaN;
  const step = (y) => {
    if (Number.isNaN(out[y])) out[y] = last;
    else last = out[y];
  };
  for (let y = 0; y < out.length; y++) step(y);
  last = NaN;
  for (let y = out.length - 1; y >= 0; y--) step(y);
  return out;
};

export function imageEdges(rows) {
  const blank = () => new Array(SIZE).fill(NaN);
  const e = { body: blank(), armIn: blank(), armOut: blank(), legIn: blank(), legOut: blank() };
  rows.forEach((runs, y) => {
    if (!runs.length) return;
    if (y < ARMPIT) e.body[y] = e.armOut[y] = runs.at(-1)[1];
    else if (y < CROTCH) {
      if (y < HAND && !runs[1]) return; // bras et buste encore collés
      e.body[y] = e.legOut[y] = runs[0][1];
      e.legIn[y] = 0;
      if (y < HAND && runs[1]) [e.armIn[y], e.armOut[y]] = runs[1];
    } else [e.legIn[y], e.legOut[y]] = runs[0];
  });
  return e;
}

function meshEdges(points, edges, part) {
  const make = () => ({ lo: new Array(SIZE).fill(Infinity), hi: new Array(SIZE).fill(-Infinity), z0: new Array(SIZE).fill(Infinity), z1: new Array(SIZE).fill(-Infinity) });
  const e = { body: make(), arm: make(), leg: make(), joint: make() };
  const flat = points.map(project);
  for (const [a, b] of edges) {
    // Arête entre deux parties : elle compte pour les deux au bassin, et
    // seulement pour le contour commun à l'épaule.
    const kinds = part[a] === part[b] ? [part[a]] : part[a] === "arm" || part[b] === "arm" ? ["joint"] : ["body", "leg"];
    const [p, q] = flat[a][1] < flat[b][1] ? [a, b] : [b, a];
    const y0 = flat[p][1];
    const y1 = flat[q][1];
    for (let y = Math.max(0, Math.ceil(y0)); y <= Math.min(SIZE - 1, y1); y++) {
      const t = y1 > y0 ? (y - y0) / (y1 - y0) : 0;
      const x = lerp(flat[p][0], flat[q][0], t);
      const z = lerp(points[p][2], points[q][2], t);
      for (const kind of kinds) {
        const m = e[kind];
        if (x < m.lo[y]) m.lo[y] = x;
        if (x > m.hi[y]) m.hi[y] = x;
        if (z < m.z0[y]) m.z0[y] = z;
        if (z > m.z1[y]) m.z1[y] = z;
      }
    }
  }
  // Chaque sommet compte aussi pour sa propre partie, même isolé.
  points.forEach((p, i) => {
    const m = e[part[i]];
    const y = Math.round(flat[i][1]);
    for (let row = y - 1; row <= y + 1; row++) {
      if (row < 0 || row >= SIZE) continue;
      m.lo[row] = Math.min(m.lo[row], flat[i][0]);
      m.hi[row] = Math.max(m.hi[row], flat[i][0]);
    }
  });
  return e;
}

// L'entrejambe du pantalon descend plus bas que celle du corps nu.
export function dropCrotch(points) {
  return points.map((p) => {
    const [x, y] = project(p);
    const k = smooth(450, 512, y) * lerp(smooth(22, 2, x), smooth(46, 4, x), smooth(-0.06, -0.01, p[2])) * smooth(606, 520, y);
    return [p[0], p[1] - 31 * k * pixel(p[2]), p[2]];
  });
}

// Le bras de l'image se détache du buste plus haut que celui du corps nu.
export function liftArmpit(points) {
  return points.map((p) => {
    const [x, y] = project(p);
    const k = smooth(74, 96, x) * smooth(138, 114, x) * smooth(236, 300, y) * smooth(420, 326, y);
    return k ? [p[0], p[1] + 10 * k * pixel(p[2]), p[2]] : p;
  });
}

// Diffuse un champ de vecteurs sur le maillage : aucune couture entre zones.
export function relax(field, neighbours, passes, frozen = () => false) {
  let now = field;
  for (let pass = 0; pass < passes; pass++) {
    now = now.map((v, i) => {
      const around = neighbours[i];
      if (!around?.length || frozen(i)) return v;
      return v.map((x, a) => 0.4 * x + (0.6 * around.reduce((s, n) => s + now[n][a], 0)) / around.length);
    });
  }
  return now;
}

// Une passe d'ajustement. `sigma` : lissage vertical ; `edgeOnly` : seuls les
// bords bougent (poches, plaques, plis) au lieu de toute la section ;
// `passes` : diffusion du déplacement sur le maillage.
export function fitPass(points, { edges, neighbours, part }, target, { sigma, edgeOnly = false, depth = 0.7, passes = 6 }) {
  const mesh = meshEdges(points, edges, part);
  const rows = Array.from({ length: SIZE }, (_, y) => y);
  const span = (list, lo, hi) => list.map((v, y) => (y >= lo && y < hi ? v : NaN));
  const delta = (want, have) => fill(gaussian(rows.map((y) => (Number.isFinite(want[y]) && Number.isFinite(have[y]) ? want[y] - have[y] : NaN)), sigma));

  const shoulder = rows.map((y) => Math.max(mesh.body.hi[y], mesh.arm.hi[y], mesh.joint.hi[y]));
  const trunk = rows.map((y) => Math.max(mesh.body.hi[y], y < CROTCH ? mesh.leg.hi[y] : -Infinity));
  const thigh = rows.map((y) => Math.max(mesh.leg.hi[y], y < CROTCH ? mesh.body.hi[y] : -Infinity));
  const dShoulder = delta(span(target.body, NECK, ARMPIT), shoulder);
  const dTrunk = delta(rows.map((y) => (y >= SPLIT[1] && y < ARMPIT ? SEAM + 1 : y >= ARMPIT && y < CROTCH ? target.body[y] : NaN)), trunk);
  const dArmOut = delta(span(target.armOut, SPLIT[0], HAND), mesh.arm.hi);
  const dArmIn = delta(rows.map((y) => (y >= ARMPIT - 24 && y < ARMPIT ? SEAM - 4 : y < HAND ? target.armIn[y] : NaN)), mesh.arm.lo);
  const dLegOut = delta(span(target.legOut, ARMPIT, SIZE), thigh);
  const dLegIn = delta(span(target.legIn, CROTCH - 50, SIZE), mesh.leg.lo);

  const at = (list, y) => {
    const i = clamp(Math.floor(y), 0, SIZE - 2);
    return lerp(list[i], list[i + 1], clamp(y - i, 0, 1));
  };
  const safe = (v) => (Number.isFinite(v) ? v : 0);

  const field = points.map((p, i) => {
    const kind = part[i];
    if (!kind || kind === "skip") return [0, 0, 0];
    const [x, py] = project(p);
    const y = Math.max(py, NECK);
    const row = clamp(Math.round(y), 0, SIZE - 1);
    let d = 0;
    let grow = 0;
    let zc = 0;
    // Déplacement interpolé entre les deux bords d'une section.
    const spread = (lo, hi, dLo, dHi) => {
      const s = clamp((x - lo) / Math.max(hi - lo, 1e-3), 0, 1);
      if (edgeOnly) return dLo * smooth(0.35, 0, s) + dHi * smooth(0.65, 1, s);
      grow = clamp((dHi - dLo) / Math.max(hi - lo, 8), -0.4, 0.8) * depth;
      return lerp(dLo, dHi, s);
    };
    if (kind === "leg") {
      const open = mesh.leg.lo[row] > 1.5;
      d = spread(open ? mesh.leg.lo[row] : 0, thigh[row], open ? at(dLegIn, y) * smooth(CROTCH - 26, CROTCH + 4, y) : 0, at(dLegOut, y));
      zc = (mesh.leg.z0[row] + mesh.leg.z1[row]) / 2;
      grow *= smooth(CROTCH, CROTCH + 70, y);
    } else {
      const joined = spread(0, shoulder[row], 0, at(dShoulder, y));
      let split;
      if (kind === "arm") {
        if (y > HAND) split = edgeOnly ? 0 : (at(dArmIn, HAND - 4) + at(dArmOut, HAND - 4)) / 2;
        else split = spread(mesh.arm.lo[row], mesh.arm.hi[row], at(dArmIn, y), at(dArmOut, y));
        zc = y > ARMPIT && y < HAND ? (mesh.arm.z0[row] + mesh.arm.z1[row]) / 2 : 0;
      } else split = spread(0, trunk[row], 0, at(dTrunk, y));
      d = lerp(safe(joined), safe(split), smooth(...SPLIT, y));
      if (!zc) grow = 0;
    }
    return [p[0] === 0 ? 0 : safe(d) * pixel(p[2]), 0, zc ? (p[2] - zc) * safe(grow) : 0];
  });
  return relax(field, neighbours, passes, (i) => points[i][0] === 0).map((d, i) => [points[i][0] === 0 ? 0 : Math.max(0, points[i][0] + d[0]), points[i][1], points[i][2] + d[2]]);
}
