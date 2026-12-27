// Génère le modèle 3D de Pandaman d'après concept-front-light.png :
//   public/models/pandaman.bin   maillage (moitié gauche), poids et squelette
//   public/models/pandaman.webp  costume, de face et de dos
// Usage : node assets-src/web-slinger/body/build.mjs [dossier de cache]
// Le corps de base (MakeHuman, CC0) est téléchargé dans le cache au besoin.
//
// 1. le corps est mis dans la pose de l'image, articulation par articulation ;
// 2. sa silhouette est ajustée à celle de l'image, ligne de pixels par ligne ;
// 3. masque, oreilles, rangers et relief de l'équipement sont ajoutés ;
// 4. tout est ramené à la pose du squelette, et l'image sert de texture.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { project, SIZE } from "./camera.mjs";
import { costume } from "./costume.mjs";
import { dropCrotch, fitPass, imageEdges, liftArmpit } from "./fit.mjs";
import { boot, ear, mask, relief } from "./gear.mjs";
import { BONES, loadBody } from "./makehuman.mjs";
import { normals, soften, subdivide, topology } from "./mesh.mjs";
import { poseBody } from "./pose.mjs";
import { readImage, silhouetteRows } from "./silhouette.mjs";
import { add, lerp, smooth } from "./vec.mjs";

const IMAGE = fileURLToPath(new URL("../concept-front-light.png", import.meta.url));
const OUT = fileURLToPath(new URL("../../../public/models/", import.meta.url));
const NECK_CUT = 126; // caché dans le masque
const LEG_CUT = 864; // caché dans la tige des rangers
const BOOT_TOP = 852;

const boneIndex = Object.fromEntries(BONES.map((b, i) => [b, i]));
const share = (weights, pattern) => [...weights].reduce((s, [b, w]) => s + (pattern.test(BONES[b]) ? w : 0), 0);
const partOf = (weights) => (share(weights, /shoulder|elbow|wrist/) > 0.5 ? "arm" : share(weights, /hip[LR]|knee|ankle/) > 0.5 ? "leg" : "body");

export async function buildModel(cache) {
  const image = await readImage(IMAGE);
  const target = imageEdges(silhouetteRows(image));
  const legTarget = { ...target, legIn: target.legIn.map((v, y) => (y < BOOT_TOP ? v : NaN)), legOut: target.legOut.map((v, y) => (y < BOOT_TOP ? v : NaN)) };

  // --- Corps ---
  const base = await loadBody(cache);
  const pose = poseBody(base);
  for (const i of base.axis) pose.posed[i][0] = 0;
  const row = (q) => q.reduce((s, i) => s + project(pose.posed[i])[1], 0) / q.length;
  const hand = (w) => share(w, /wrist/);
  const kept = base.quads.filter((q) => (row(q) > NECK_CUT && row(q) < LEG_CUT) || q.some((i) => hand(base.skin[i]) > 0.1));
  const ids = new Map([...new Set(kept.flat())].map((v, i) => [v, i]));
  let quads = kept.map((q) => q.map((i) => ids.get(i)));
  let points = [...ids.keys()].map((i) => pose.posed[i]);
  let skins = [...ids.keys()].map((i) => base.skin[i]);

  let topo = topology(quads, points.length);
  const px = (p) => project(p);
  const cloth = (_, i) => (hand(skins[i]) > 0.05 ? 0 : 1);
  points = soften(points, topo.neighbours, cloth, [0.4, -0.42, 0.4, -0.42, 0.4, -0.42]);
  const crotch = (p) => {
    const [x, y] = px(p);
    return p[2] > -0.03 ? smooth(56, 46, x) * smooth(436, 456, y) * smooth(600, 575, y) : smooth(34, 18, x) * smooth(470, 495, y) * smooth(600, 575, y);
  };
  points = soften(points, topo.neighbours, crotch, new Array(60).fill(0.7));
  points = liftArmpit(dropCrotch(points));
  const glutes = (p) => (p[2] < -0.02 ? smooth(80, 60, px(p)[0]) * smooth(478, 496, px(p)[1]) * smooth(560, 535, px(p)[1]) : 0);
  points = soften(points, topo.neighbours, glutes, new Array(24).fill(0.6));
  let shape = { ...topo, part: skins.map(partOf) };
  // Plis d'aisselle, hanches et poitrine : c'est un costume, pas de la peau.
  const folds = (p, i) => {
    const [x, y] = px(p);
    const armpit = smooth(74, 88, x) * smooth(134, 120, x) * smooth(275, 295, y) * smooth(362, 340, y);
    const waist = smooth(62, 78, x) * smooth(425, 445, y) * smooth(520, 495, y);
    const chest = p[2] > 0 && x < 84 ? 0.8 * smooth(236, 262, y) * smooth(306, 290, y) * smooth(18, 34, x) : 0;
    return cloth(p, i) * Math.max(armpit, waist, chest);
  };
  points = soften(points, topo.neighbours, folds, new Array(60).fill(0.7));
  for (const [sigma, passes] of [[14, 14], [10, 12], [8, 10], [6, 8], [5, 6], [4, 5]]) points = fitPass(points, shape, legTarget, { sigma, passes });
  points = soften(points, topo.neighbours, (p, i) => (px(p)[1] > 300 && p[2] > 0 && px(p)[0] < 74 ? 0 : folds(p, i)), new Array(40).fill(0.7));
  points = soften(points, topo.neighbours, crotch, new Array(16).fill(0.6));
  points = fitPass(points, shape, legTarget, { sigma: 5, passes: 6 });

  ({ points, skins, quads } = subdivide(quads, points, skins));
  topo = topology(quads, points.length);
  shape = { ...topo, part: skins.map(partOf) };
  points = fitPass(points, shape, legTarget, { sigma: 4, passes: 4 });
  // Plastron : zones claires de l'image, emblème compris.
  const isWhite = (dx, y) => (dx < 48 && y > 205 && y < 300 ? 1 : y > 180 && dx < 112 ? smooth(110, 190, image.L[Math.round(y) * SIZE + Math.round(512 + dx)]) : 0);
  let n = normals(points, quads);
  const raised = points.map((p, i) => add(p, relief(p, n[i], shape.part[i], isWhite)));
  points = raised.map((p, i) => (points[i][0] === 0 ? [0, p[1], p[2]] : p));
  points = soften(points, topo.neighbours, (p, i) => (px(p)[0] < 74 ? 0 : 0.8 * folds(p, i)), new Array(16).fill(0.6));
  const chest = (p) => (p[2] > 0.02 ? smooth(110, 100, px(p)[0]) * smooth(196, 212, px(p)[1]) * smooth(300, 284, px(p)[1]) : 0);
  points = soften(points, topo.neighbours, chest, new Array(50).fill(0.6));
  for (const [sigma, passes] of [[4, 4], [3, 3], [2.5, 2], [2, 2], [1.5, 1]]) points = fitPass(points, shape, legTarget, { sigma, passes, edgeOnly: true });
  // Le cou et le bas du pantalon rentrent dans le masque et les rangers.
  points = points.map((p) => {
    const [x, y] = px(p);
    if (y < 150) return [p[0] * (1 - 0.3 * smooth(148, 128, y)), p[1], p[2] - 0.012 * smooth(148, 128, y)];
    if (y > 846 && x < 150) {
      const c = [pose.image.ankle[0] - 0.004, 0, pose.image.ankle[2] - 0.018];
      const r = Math.hypot(p[0] - c[0], p[2] - c[2]);
      const k = Math.min(1, lerp(0.07, 0.034, smooth(846, 860, y)) / r);
      return [c[0] + (p[0] - c[0]) * k, p[1], c[2] + (p[2] - c[2]) * k];
    }
    return p;
  });

  // --- Équipement ---
  const model = { points: [], normals: [], skins: [], quads: [], kinds: [] };
  const append = (part, skin, kind = 0) => {
    const offset = model.points.length;
    model.normals.push(...normals(part.points, part.quads));
    part.points.forEach((p, i) => {
      model.points.push(p);
      model.skins.push(skin(p, i));
      model.kinds.push(kind);
    });
    for (const q of part.quads) model.quads.push(q.map((i) => i + offset));
  };
  // L'entrejambe du pantalon suit les deux cuisses : il ne pend pas, accroupi.
  skins = skins.map((w, i) => {
    const [x, y] = px(points[i]);
    const k = shape.part[i] === "arm" ? 0 : 0.5 * smooth(430, 540, y) * smooth(600, 560, y) * smooth(48, 18, x);
    if (!k) return w;
    const own = 0.5 + 0.5 * smooth(0, 26, x);
    const out = new Map([...w].map(([b, v]) => [b, v * (1 - k)]));
    for (const [bone, v] of [["hipL", own], ["hipR", 1 - own]]) out.set(boneIndex[bone], (out.get(boneIndex[bone]) ?? 0) + v * k);
    return out;
  });
  append({ points, quads }, (_, i) => skins[i]);
  const onHead = new Map([[boneIndex.head, 1]]);
  append(mask(), () => onHead);
  append(ear(), () => onHead, 1);

  const boots = boot(pose.image.ankle);
  const bootShape = { ...topology(boots.quads, boots.points.length), part: boots.points.map(() => "leg") };
  const bootTarget = { ...target, legIn: target.legIn.map((v, y) => (y > BOOT_TOP + 4 ? v : NaN)), legOut: target.legOut.map((v, y) => (y > BOOT_TOP + 4 ? v : NaN)) };
  for (const [sigma, passes] of [[14, 6], [9, 4], [6, 3], [4, 2], [3, 2]]) boots.points = fitPass(boots.points, bootShape, bootTarget, { sigma, passes, depth: 0.2 });
  append(boots, (p) => {
    const k = smooth(0.1, 0.16, p[1]);
    return new Map([[boneIndex.ankleL, 1 - k], [boneIndex.kneeL, k]]);
  });
  return { ...model, pose, base, image };
}

function encode({ points, normals: ns, skins, quads, kinds, pose, base }) {
  const SCALE = 2 / 32767;
  const UV_SCALE = 1 / 30;
  const count = points.length;
  if (count * 2 > 65535) throw new Error(`trop de sommets : ${count}`);
  const position = new Int16Array(count * 3);
  const uv = new Int16Array(count * 2);
  const suit = new Int8Array(count * 2);
  const skinIndex = new Uint8Array(count * 4);
  const skinWeight = new Uint8Array(count * 4);
  points.forEach((p, i) => {
    pose.unpose(p, skins[i]).forEach((x, a) => (position[i * 3 + a] = Math.round((p[0] === 0 && a === 0 ? 0 : x) / SCALE)));
    project(p).forEach((x, a) => (uv[i * 2 + a] = Math.round(x / UV_SCALE)));
    suit.set([Math.round(ns[i][2] * 127), kinds[i]], i * 2);
    const top = [...skins[i]].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((s, [, w]) => s + w, 0) || 1;
    let left = 255;
    top.forEach(([b, w], j) => {
      const q = j === top.length - 1 ? left : Math.min(left, Math.round((w / total) * 255));
      left -= q;
      skinIndex[i * 4 + j] = b;
      skinWeight[i * 4 + j] = q;
    });
  });
  const tris = [];
  for (const [a, b, c, d] of quads) {
    if (a !== b && b !== c && a !== c) tris.push(a, b, c);
    if (a !== c && c !== d && a !== d) tris.push(a, c, d);
  }
  const left = Object.fromEntries(Object.entries(pose.joints).map(([n, p]) => [`${n}L`, p]));
  const joints = { hips: base.joint("root"), spine: base.joint("spine04"), chest: base.joint("spine02"), neck: base.joint("neck01"), head: base.joint("head"), ...left };
  const round = (v) => v.map((x) => +x.toFixed(5));
  let head = JSON.stringify({
    vertices: count,
    triangles: tris.length / 3,
    scale: SCALE,
    uvScale: UV_SCALE,
    bones: BONES,
    joints: Object.fromEntries(Object.entries(joints).map(([n, p]) => [n, round(p)])),
  });
  while (Buffer.byteLength(head) % 4) head += " ";
  const size = Buffer.alloc(4);
  size.writeUInt32LE(Buffer.byteLength(head));
  return Buffer.concat([size, Buffer.from(head), ...[position, uv, suit, skinIndex, skinWeight, new Uint16Array(tris)].map((a) => Buffer.from(a.buffer))]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cache = process.argv[2] ?? `${tmpdir()}/pandaman-makehuman`;
  const model = await buildModel(cache);
  mkdirSync(OUT, { recursive: true });
  const bin = encode(model);
  writeFileSync(`${OUT}pandaman.bin`, bin);
  const { size } = await costume(IMAGE, model.image, `${OUT}pandaman.webp`);
  console.log(`${model.points.length * 2} sommets, maillage ${Math.round(bin.length / 1024)} Ko, costume ${Math.round(size / 1024)} Ko`);
}
