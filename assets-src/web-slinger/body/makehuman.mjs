// Corps de base MakeHuman (https://github.com/makehumancommunity/makehuman) :
// maillage, morphologies et poids de skinning, publiés en CC0.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { HEIGHT } from "./camera.mjs";

const DATA = "https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data";
const MACRO = "targets/macrodetails";
// Jeune homme très musclé, puis muscles réglés un par un. [fichier, dosage]
const TARGETS = [
  [`${MACRO}/caucasian-male-young.target`, 1],
  [`${MACRO}/universal-male-young-maxmuscle-averageweight.target`, 1],
  [`${MACRO}/proportions/male-young-maxmuscle-averageweight-idealproportions.target`, 1],
  ["armslegs/l-upperarm-shoulder-muscle-incr.target", 0.8],
  ["armslegs/l-upperarm-muscle-incr.target", 0.9],
  ["armslegs/l-lowerarm-muscle-incr.target", 0.8],
  ["armslegs/l-upperleg-muscle-incr.target", 0.6],
  ["armslegs/l-lowerleg-muscle-incr.target", 0.6],
  ["torso/torso-muscle-pectoral-incr.target", 1],
  ["torso/torso-muscle-dorsi-incr.target", 0.8],
  ["torso/torso-vshape-incr.target", 0.5],
  ["stomach/stomach-tone-incr.target", 1],
].map(([path, weight]) => [path.startsWith("targets/") ? path : `targets/${path}`, weight]);

export const BONES = [
  "hips", "spine", "chest", "head",
  "shoulderL", "elbowL", "wristL", "shoulderR", "elbowR", "wristR",
  "hipL", "kneeL", "ankleL", "hipR", "kneeR", "ankleR",
];

// Regroupement des 163 os de MakeHuman sur notre squelette.
function target(name) {
  const side = name.endsWith(".R") ? "R" : "L";
  if (/^(root|pelvis)/.test(name)) return [["hips", 1]];
  if (/^spine05/.test(name)) return [["hips", 0.5], ["spine", 0.5]];
  if (/^spine0[43]/.test(name)) return [["spine", 1]];
  if (/^(spine|breast|clavicle|neck01)/.test(name)) return [["chest", 1]];
  if (/^shoulder01/.test(name)) return [["chest", 0.5], [`shoulder${side}`, 0.5]];
  if (/^upperarm/.test(name)) return [[`shoulder${side}`, 1]];
  if (/^lowerarm/.test(name)) return [[`elbow${side}`, 1]];
  if (/^(wrist|finger|metacarpal)/.test(name)) return [[`wrist${side}`, 1]];
  if (/^upperleg/.test(name)) return [[`hip${side}`, 1]];
  if (/^lowerleg/.test(name)) return [[`knee${side}`, 1]];
  if (/^(foot|toe)/.test(name)) return [[`ankle${side}`, 1]];
  if (/^neck02/.test(name)) return [["chest", 0.5], ["head", 0.5]];
  return [["head", 1]];
}

export async function loadBody(cache) {
  mkdirSync(cache, { recursive: true });
  const read = async (path) => {
    const file = `${cache}/${path.split("/").pop()}`;
    if (!existsSync(file)) {
      const res = await fetch(`${DATA}/${path}`);
      if (!res.ok) throw new Error(`${path} : ${res.status}`);
      writeFileSync(file, await res.text());
    }
    return readFileSync(file, "utf8");
  };

  const verts = [];
  const quads = [];
  let group = "";
  for (const line of (await read("3dobjs/base.obj")).split("\n")) {
    const f = line.trim().split(/\s+/);
    if (f[0] === "v") verts.push(f.slice(1, 4).map(Number));
    else if (f[0] === "g") group = f[1];
    else if (f[0] === "f" && group === "body") quads.push(f.slice(1).map((x) => parseInt(x) - 1));
  }
  for (const [path, weight] of TARGETS) {
    for (const line of (await read(path)).split("\n")) {
      if (!line || line.startsWith("#")) continue;
      const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
      verts[i][0] += x * weight;
      verts[i][1] += y * weight;
      verts[i][2] += z * weight;
    }
  }
  // Semelles à y = 0, taille fixée.
  const ys = [...new Set(quads.flat())].map((i) => verts[i][1]);
  const min = Math.min(...ys);
  const k = HEIGHT / (Math.max(...ys) - min);
  for (const v of verts) {
    v[1] -= min;
    for (let a = 0; a < 3; a++) v[a] *= k;
  }

  const skel = JSON.parse(await read("rigs/default.mhskel"));
  const joint = (bone, end = "head") => {
    const ids = skel.joints[skel.bones[bone][end]];
    return [0, 1, 2].map((a) => ids.reduce((s, i) => s + verts[i][a], 0) / ids.length);
  };

  const raw = JSON.parse(await read("rigs/default_weights.mhw")).weights;
  const skin = verts.map(() => new Map());
  for (const [name, list] of Object.entries(raw)) {
    for (const [bone, share] of target(name)) {
      const b = BONES.indexOf(bone);
      for (const [i, w] of list) skin[i].set(b, (skin[i].get(b) ?? 0) + w * share);
    }
  }
  // Moitié gauche seulement (x ≥ 0) : le modèle est symétrique, comme l'image.
  // Les faces à cheval sur l'axe sont coupées en deux, au milieu.
  const EPS = 1e-4;
  const axis = new Set();
  const middle = new Map();
  const mirrored = (w) => new Map([...w].map(([b, x]) => [BONES.indexOf(BONES[b].replace(/[LR]$/, (s) => (s === "L" ? "R" : "L"))), x]));
  const half = (left) => {
    if (middle.has(left)) return middle.get(left);
    const v = verts[left];
    const w = new Map();
    for (const side of [skin[left], mirrored(skin[left])]) for (const [b, x] of side) w.set(b, (w.get(b) ?? 0) + x / 2);
    const id = verts.push([0, v[1], v[2]]) - 1;
    skin.push(w);
    middle.set(left, id);
    return id;
  };
  const left = [];
  for (const q of quads) {
    const xs = q.map((i) => verts[i][0]);
    if (Math.max(...xs) < EPS) continue;
    const twin = (i) => q.filter((j) => verts[j][0] > EPS).sort((a, b) => Math.hypot(verts[a][1] - verts[i][1], verts[a][2] - verts[i][2]) - Math.hypot(verts[b][1] - verts[i][1], verts[b][2] - verts[i][2]))[0];
    left.push(q.map((i) => (verts[i][0] < -EPS ? half(twin(i)) : i)));
  }
  for (const i of new Set(left.flat())) {
    if (Math.abs(verts[i][0]) > EPS) continue;
    verts[i][0] = 0;
    axis.add(i);
  }
  return { verts, quads: left, axis, skin, raw, joint };
}
