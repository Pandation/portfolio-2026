// Équipement modélisé d'après l'image : masque, oreilles, rangers, et relief
// des plaques, poches et genouillères posé sur le corps.
import { pixel, project, unproject } from "./camera.mjs";
import { polygonize } from "./mesh.mjs";
import { add, clamp, lerp, mul, smooth } from "./vec.mjs";

// Courbe lisse passant par des points [y, valeur] (Catmull-Rom monotone).
export function curve(points) {
  return (y) => {
    if (y <= points[0][0]) return points[0][1];
    if (y >= points.at(-1)[0]) return points.at(-1)[1];
    const i = points.findIndex((p) => p[0] > y) - 1;
    const [p0, p1, p2, p3] = [points[Math.max(i - 1, 0)], points[i], points[i + 1], points[Math.min(i + 2, points.length - 1)]];
    const t = (y - p1[0]) / (p2[0] - p1[0]);
    const slope = (a, b) => (b[0] === a[0] ? 0 : (b[1] - a[1]) / (b[0] - a[0]));
    const m1 = slope(p0, p2) * (p2[0] - p1[0]);
    const m2 = slope(p1, p3) * (p2[0] - p1[0]);
    return (2 * t ** 3 - 3 * t ** 2 + 1) * p1[1] + (t ** 3 - 2 * t ** 2 + t) * m1 + (3 * t ** 2 - 2 * t ** 3) * p2[1] + (t ** 3 - t ** 2) * m2;
  };
}

export const inPolygon = (poly, x, y) => {
  let inside = false;
  let d = Infinity;
  poly.forEach(([x1, y1], i) => {
    const [x2, y2] = poly[(i + 1) % poly.length];
    const t = clamp(((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2), 0, 1);
    d = Math.min(d, Math.hypot(x - x1 - t * (x2 - x1), y - y1 - t * (y2 - y1)));
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  });
  return inside ? -d : d;
};

// --- Tête -------------------------------------------------------------------

export const HEAD_TOP = 23;
const CHIN = 166;
// Demi-largeur du masque relevée sur l'image, en pixels.
export const headWidth = curve([[23, 0], [24.5, 11], [28, 20.5], [33, 29], [40, 38], [48, 44.5], [57, 49.5], [70, 53], [84, 54.5], [98, 54], [110, 51.5], [120, 48.5], [130, 44], [140, 39], [148, 33], [155, 26.5], [160, 20], [164, 12], [166, 0]]);
// Profil (de face, l'image ne le donne pas) : devant et derrière, en mètres.
const front = curve([[23, 0.05], [24.5, 0.075], [28, 0.095], [33, 0.112], [40, 0.127], [50, 0.142], [62, 0.151], [75, 0.156], [90, 0.157], [105, 0.161], [120, 0.163], [133, 0.16], [145, 0.154], [155, 0.144], [161, 0.13], [166, 0.09]]);
const back = curve([[23, 0.05], [24.5, 0.02], [28, -0.002], [33, -0.021], [40, -0.038], [50, -0.054], [62, -0.065], [78, -0.07], [95, -0.067], [110, -0.058], [124, -0.045], [138, -0.028], [150, -0.005], [160, 0.025], [166, 0.09]]);
const PATCH = [[28, 72], [43, 76], [48, 88], [47, 102], [40, 115], [27.5, 128], [17, 117], [8.5, 106], [7, 98], [14, 82]];

export function mask() {
  const points = [];
  const quads = [];
  const ROWS = 60;
  const COLS = 40;
  for (let r = 0; r <= ROWS; r++) {
    // Rangées resserrées au sommet et au menton.
    const t = (1 - Math.cos((r / ROWS) * Math.PI)) / 2;
    const y = lerp(HEAD_TOP, CHIN, lerp(t, r / ROWS, 0.35));
    const w = headWidth(y) * 1.022;
    const zf = front(y);
    const zb = back(y);
    const zc = lerp(zb, zf, 0.48);
    for (let c = 0; c <= COLS; c++) {
      const a = (c / COLS) * Math.PI; // 0 = devant, π = derrière
      const sx = Math.sin(a) ** (2 / 2.15);
      const cz = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** (2 / (a < Math.PI / 2 ? 2.2 : 2.05));
      const dx = w * sx;
      let z = zc + (cz > 0 ? zf - zc : zc - zb) * cz;
      if (a < Math.PI / 2) {
        // Arête du nez sous le tissu, joues creusées, orbites enfoncées.
        z += 0.007 * Math.exp(-((dx / 8) ** 2)) * smooth(84, 106, y) * smooth(142, 122, y);
        z -= 0.006 * Math.exp(-(((dx - 30) / 15) ** 2)) * smooth(110, 132, y) * smooth(160, 142, y);
        z -= 0.0045 * smooth(3, -4, inPolygon(PATCH, dx, y));
        z += 0.004 * Math.exp(-(((dx - 26) / 9) ** 2 + ((y - 98) / 8) ** 2));
      }
      // Le menton descend devant, la nuque remonte derrière.
      const drop = clamp((z - 0.045) / 0.1, -1, 0) * 16 * smooth(100, 160, y);
      const p = unproject(dx, y + drop, z);
      points.push(c === 0 || c === COLS ? [0, p[1], p[2]] : p);
    }
  }
  const id = (r, c) => r * (COLS + 1) + c;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) quads.push([id(r, c), id(r + 1, c), id(r + 1, c + 1), id(r, c + 1)]);
  return { points, quads };
}

// Oreille ronde en fourrure.
export function ear() {
  const points = [];
  const quads = [];
  const ROWS = 26;
  const COLS = 44;
  const R = 21.8;
  const Z = 0.03;
  const center = unproject(51, 39.5, Z);
  const r = R * pixel(Z);
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i <= ROWS; i++) {
    const phi = (i / ROWS) * Math.PI;
    for (let j = 0; j < COLS; j++) {
      const a = (j / COLS) * Math.PI * 2;
      const tuft = 1 + (random() - 0.6) * 0.05 * Math.sin(phi);
      const n = [Math.sin(phi) * Math.cos(a) * r * tuft, Math.sin(phi) * Math.sin(a) * r * tuft, Math.cos(phi) * 0.024];
      // Pavillon légèrement creusé devant.
      if (n[2] > 0) n[2] -= 0.007 * smooth(0.75, 0.2, Math.sin(phi));
      points.push(add(center, n));
    }
  }
  for (let i = 0; i < ROWS; i++) for (let j = 0; j < COLS; j++) quads.push([i * COLS + j, (i + 1) * COLS + j, (i + 1) * COLS + ((j + 1) % COLS), i * COLS + ((j + 1) % COLS)]);
  return { points, quads };
}

// --- Rangers ----------------------------------------------------------------

const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};
const smax = (a, b, k) => -smin(-a, -b, k);
// Capsule à deux rayons, aplatie en largeur par `flat`.
const cone = (p, a, b, r1, r2, flat = 1) => {
  const q = [(p[0] - a[0]) / flat, p[1] - a[1], p[2] - a[2]];
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const t = clamp((q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), 0, 1);
  return Math.hypot(q[0] - d[0] * t, q[1] - d[1] * t, q[2] - d[2] * t) - lerp(r1, r2, t);
};

const YAW = 0.36; // pieds ouverts, comme sur l'image
const SHAFT_TOP = 0.262;

// Repère de la botte : x vers l'extérieur, y = 0 au sol, z vers la pointe.
function bootDistance(x, y, z) {
  const p = [x, y, z];
  // Semelle : empreinte extrudée, crampons.
  const width = Math.hypot(x, z - clamp(z, -0.055, 0.168)) - lerp(0.043, 0.056, smooth(-0.03, 0.12, z));
  let sole = smax(width, Math.max(y - 0.036, -y), 0.006);
  const lug = Math.abs((((z + 0.2) % 0.026) + 0.026) % 0.026 - 0.013) - 0.0045;
  sole = Math.max(sole, -Math.max(lug, y - 0.011, -(width + 0.009)));
  // Tige, coup de pied, coque.
  let upper = cone(p, [0, 0.09, -0.022], [0, 0.3, -0.032], 0.051, 0.055, 0.94);
  upper = smin(upper, cone(p, [0, 0.052, -0.05], [0, 0.075, 0], 0.044, 0.05), 0.03);
  upper = smin(upper, cone(p, [0, 0.115, 0.01], [0.002, 0.048, 0.155], 0.045, 0.05), 0.045);
  const toe = Math.hypot((x - 0.002) / 1.06, (y - 0.044) / 0.86, z - 0.156) - 0.056;
  upper = smin(upper, toe, 0.012);
  // Coque rapportée, col matelassé, sangle.
  if (z > 0.118) upper -= 0.0025 * smooth(0.118, 0.123, z);
  upper -= 0.004 * smooth(0.232, 0.24, y);
  const strap = Math.max(upper - 0.0045, Math.abs(y - 0.222) - 0.0125);
  upper = Math.max(upper, y - SHAFT_TOP, 0.03 - y);
  return Math.min(smin(sole, upper, 0.005), strap);
}

export function boot(ankle) {
  const mesh = polygonize(bootDistance, [-0.08, -0.01, -0.12], [0.08, 0.275, 0.235], 0.0056);
  const c = Math.cos(YAW);
  const s = Math.sin(YAW);
  const points = mesh.points.map(([x, y, z]) => {
    const lean = (y - 0.06) * -0.1; // la tige suit la jambe écartée
    return [ankle[0] + x * c + z * s + Math.min(lean, 0), y, ankle[2] - x * s + z * c + 0.004];
  });
  return { points, quads: mesh.quads };
}

// --- Relief posé sur le corps -------------------------------------------------

// Polygones relevés sur l'image, côté gauche : [dx, y]. `side` : de quel côté.
const PLATES = [
  { name: "yoke", part: "body", h: 0.005, poly: [[50, 168], [90, 184], [86, 207], [52, 192]] },
  { name: "shoulder-top", h: 0.009, poly: [[95, 185], [136, 201], [126, 223], [108, 221], [89, 204]] },
  { name: "shoulder-out", h: 0.012, poly: [[139, 204], [164, 226], [172, 271], [166, 286], [146, 266], [127, 246], [126, 224]] },
  { name: "shoulder-low", h: 0.007, poly: [[103, 222], [125, 225], [125, 243], [104, 243]] },
  { name: "forearm", part: "arm", h: 0.006, poly: [[196, 367], [222, 380], [240, 482], [220, 484], [210, 455], [203, 417], [188, 393]] },
  { name: "cuff", part: "arm", h: 0.005, poly: [[186, 473], [240, 464], [244, 488], [196, 493]] },
  { name: "pocket-top", part: "leg", h: 0.01, poly: [[89, 507], [99, 502], [125, 502], [125, 528], [106, 528], [95, 534]] },
  { name: "pocket", part: "leg", h: 0.009, poly: [[96, 534], [125, 528], [128, 632], [102, 630], [98, 594]] },
  { name: "pocket-strap", part: "leg", h: 0.014, poly: [[89, 575], [111, 545], [128, 545], [128, 583], [110, 583], [97, 593]] },
  { name: "knee", part: "leg", h: 0.013, side: "front", poly: [[74, 684], [108, 675], [119, 690], [118, 722], [108, 745], [95, 747], [68, 720], [67, 704]] },
];
const PECS = [[2, 214], [55, 196], [92, 218], [102, 252], [92, 280], [66, 297], [34, 301], [3, 293]];
const ABS = [[21, 341, 17, 13], [20, 370, 17, 13], [19, 404, 16, 18]];

// Déplacement le long de la normale, en mètres.
export function relief(point, normal, part, isWhite) {
  const [dx, y] = project(point);
  let h = 0;
  for (const plate of PLATES) {
    if (plate.part && plate.part !== part) continue;
    if (plate.side === "front" && normal[2] < 0) continue;
    const d = inPolygon(plate.poly, dx, y);
    if (d < 8) h = Math.max(h, plate.h * smooth(6, -5, d));
  }
  if (part === "body" && normal[2] > 0) {
    h += 0.003 * isWhite(dx, y);
    h += 0.004 * smooth(6, -20, inPolygon(PECS, dx, y));
    for (const [cx, cy, rx, ry] of ABS) h += 0.006 * Math.exp(-(((dx - cx) / rx) ** 4 + ((y - cy) / ry) ** 4));
  }
  // Plis du tissu : coude, genou, revers bouffant au-dessus des rangers.
  const fold = (y0, y1, period, tilt) => smooth(y0, y0 + 12, y) * smooth(y1, y1 - 12, y) * Math.sin(((y + dx * tilt) / period) * Math.PI * 2);
  if (part === "arm") h += 0.0025 * fold(340, 388, 13, -0.35);
  if (part === "leg") h += 0.003 * fold(636, 678, 15, 0.25) + 0.0035 * fold(790, 852, 17, 0.2) + 0.006 * smooth(795, 825, y) * smooth(856, 838, y);
  return mul(normal, h);
}
