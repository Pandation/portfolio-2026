// Génère public/models/pandaman-body.bin à partir du corps de base de MakeHuman
// (https://github.com/makehumancommunity/makehuman, assets publiés en CC0).
// Usage : node build.mjs <dossier des sources>, qui contient base.obj, skel.json
// (rigs/default.mhskel), weights.json (rigs/default_weights.mhw) et les cibles
// *.t de targets/macrodetails (voir MIX).
//
// Format : u32 taille du JSON, JSON (joints, comptes), puis positions i16×3 (× SCALE),
// indices de peau u8×4, poids u8×4 et triangles u16×3.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = process.argv[2];
const read = (name) => readFileSync(`${src}/${name}`, "utf8");

// Jeune homme sec et musclé, proportions idéales.
const MUSCLE = 0.8;
const LEAN = 0.55;
const MIX = [["race.t", 1]];
for (const [m, wm] of [["maxmuscle", MUSCLE], ["averagemuscle", 1 - MUSCLE]]) {
  for (const [w, ww] of [["minweight", LEAN], ["averageweight", 1 - LEAN]]) {
    MIX.push([`u-${m}-${w}.t`, wm * ww], [`p-${m}-${w}.t`, wm * ww]);
  }
}
const HEIGHT = 1.8;
const SMOOTH_PASSES = 3;
const SCALE = 2 / 32767;

const verts = [];
let quads = [];
let group = "";
for (const line of read("base.obj").split("\n")) {
  const f = line.trim().split(/\s+/);
  if (f[0] === "v") verts.push(f.slice(1, 4).map(Number));
  else if (f[0] === "g") group = f[1];
  else if (f[0] === "f" && group === "body") quads.push(f.slice(1).map((x) => parseInt(x) - 1));
}
for (const [file, weight] of MIX) {
  for (const line of read(file).split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
    verts[i][0] += x * weight;
    verts[i][1] += y * weight;
    verts[i][2] += z * weight;
  }
}

// Mise à l'échelle : semelles à y = 0, taille fixée.
const used = [...new Set(quads.flat())];
const minY = Math.min(...used.map((i) => verts[i][1]));
const maxY = Math.max(...used.map((i) => verts[i][1]));
const k = HEIGHT / (maxY - minY);
for (const v of verts) {
  v[1] -= minY;
  for (let a = 0; a < 3; a++) v[a] *= k;
}

const skel = JSON.parse(read("skel.json"));
const joint = (bone, end = "head") => {
  const ids = skel.joints[skel.bones[bone][end]];
  return [0, 1, 2].map((a) => ids.reduce((s, i) => s + verts[i][a], 0) / ids.length);
};
const joints = {
  hips: joint("root"),
  spine: joint("spine04"),
  chest: joint("spine02"),
  neck: joint("neck01"),
  head: joint("head"),
  shoulderL: joint("upperarm01.L"),
  elbowL: joint("lowerarm01.L"),
  wristL: joint("wrist.L"),
  knuckleL: joint("finger3-1.L"),
  hipL: joint("upperleg01.L"),
  kneeL: joint("lowerleg01.L"),
  ankleL: joint("foot.L"),
};

// Regroupement des 163 os de MakeHuman sur notre squelette.
const BONES = ["hips", "spine", "chest", "head", "shoulderL", "elbowL", "wristL", "shoulderR", "elbowR", "wristR", "hipL", "kneeL", "ankleL", "hipR", "kneeR", "ankleR"];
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
const skin = verts.map(() => new Map());
for (const [name, list] of Object.entries(JSON.parse(read("weights.json")).weights)) {
  for (const [bone, share] of target(name)) {
    const b = BONES.indexOf(bone);
    for (const [i, w] of list) skin[i].set(b, (skin[i].get(b) ?? 0) + w * share);
  }
}

// Le masque et les chaussures sont modélisés à part : on coupe au cou et aux chevilles.
const neckCut = joints.neck[1] + (joints.head[1] - joints.neck[1]) * 0.55;
const ankleCut = joints.ankleL[1] + 0.035;
quads = quads.filter((q) => {
  const y = q.reduce((s, i) => s + verts[i][1], 0) / q.length;
  return y < neckCut && y > ankleCut;
});

// Lissage léger du tronc et des membres (pas des mains) : la peau devient costume.
const neighbours = new Map();
for (const q of quads) {
  q.forEach((a, j) => {
    const b = q[(j + 1) % q.length];
    for (const [m, n] of [[a, b], [b, a]]) (neighbours.get(m) ?? neighbours.set(m, new Set()).get(m)).add(n);
  });
}
const isHand = (i) => ["wristL", "wristR"].some((b) => (skin[i].get(BONES.indexOf(b)) ?? 0) > 0.05);
for (let pass = 0; pass < SMOOTH_PASSES * 2; pass++) {
  const f = pass % 2 ? -0.42 : 0.4; // Taubin : lisse sans faire maigrir
  const next = new Map();
  for (const [i, set] of neighbours) {
    if (isHand(i) || set.size < 3) continue;
    next.set(i, [0, 1, 2].map((a) => verts[i][a] + f * ([...set].reduce((s, n) => s + verts[n][a], 0) / set.size - verts[i][a])));
  }
  for (const [i, v] of next) verts[i] = v;
}

// Bassin lissé (c'est un costume, pas de la peau) et taille affinée.
const inPelvis = (v) => Math.abs(v[0]) < 0.075 && v[1] > joints.hips[1] - 0.17 && v[1] < joints.hips[1] + 0.09;
for (let pass = 0; pass < 24; pass++) {
  const next = new Map();
  for (const [i, set] of neighbours) {
    if (!inPelvis(verts[i])) continue;
    next.set(i, [0, 1, 2].map((a) => verts[i][a] * 0.5 + (0.5 * [...set].reduce((s, n) => s + verts[n][a], 0)) / set.size));
  }
  for (const [i, v] of next) verts[i] = v;
}
const armBones = ["shoulderL", "elbowL", "wristL", "shoulderR", "elbowR", "wristR"].map((b) => BONES.indexOf(b));
for (const i of neighbours.keys()) {
  const arm = armBones.reduce((s, b) => s + (skin[i].get(b) ?? 0), 0);
  const waist = Math.exp(-(((verts[i][1] - joints.spine[1] - 0.03) / 0.11) ** 2)) * Math.max(0, 1 - arm);
  verts[i][0] *= 1 - 0.13 * waist;
}

// Une passe de subdivision de Catmull-Clark, pour des contours sans facettes.
const pts = [];
const weights = [];
const mix = (ids) => {
  const m = new Map();
  for (const w of ids) for (const [b, x] of w) m.set(b, (m.get(b) ?? 0) + x / ids.length);
  return m;
};
const avg = (list) => [0, 1, 2].map((a) => list.reduce((s, p) => s + p[a], 0) / list.length);
const facePoint = quads.map((q) => avg(q.map((i) => verts[i])));
const edges = new Map();
const vFaces = new Map();
quads.forEach((q, f) =>
  q.forEach((a, j) => {
    const b = q[(j + 1) % q.length];
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    (edges.get(key) ?? edges.set(key, { a, b, faces: [] }).get(key)).faces.push(f);
    (vFaces.get(a) ?? vFaces.set(a, new Set()).get(a)).add(f);
  }),
);
const vEdges = new Map();
for (const e of edges.values()) for (const v of [e.a, e.b]) (vEdges.get(v) ?? vEdges.set(v, []).get(v)).push(e);
const push = (p, w) => (pts.push(p), weights.push(w), pts.length - 1);
const vId = new Map();
for (const [v, es] of vEdges) {
  const border = es.filter((e) => e.faces.length === 1);
  let p;
  if (border.length) p = avg([verts[v], verts[v], verts[v], ...border.map((e) => verts[e.a === v ? e.b : e.a])]);
  else {
    const n = es.length;
    const F = avg([...vFaces.get(v)].map((f) => facePoint[f]));
    const R = avg(es.map((e) => avg([verts[e.a], verts[e.b]])));
    p = [0, 1, 2].map((a) => (F[a] + 2 * R[a] + (n - 3) * verts[v][a]) / n);
  }
  vId.set(v, push(p, skin[v]));
}
for (const e of edges.values()) {
  const ends = [verts[e.a], verts[e.b]];
  e.id = push(avg(e.faces.length === 2 ? [...ends, ...e.faces.map((f) => facePoint[f])] : ends), mix([skin[e.a], skin[e.b]]));
}
const tris = [];
quads.forEach((q, f) => {
  const c = push(facePoint[f], mix(q.map((i) => skin[i])));
  q.forEach((a, j) => {
    const edge = (x, y) => edges.get(x < y ? `${x}_${y}` : `${y}_${x}`).id;
    const next = edge(a, q[(j + 1) % q.length]);
    const prev = edge(q[(j + q.length - 1) % q.length], a);
    tris.push(vId.get(a), next, c, vId.get(a), c, prev);
  });
});
if (pts.length > 65535) throw new Error(`trop de sommets : ${pts.length}`);

const skinIndex = new Uint8Array(pts.length * 4);
const skinWeight = new Uint8Array(pts.length * 4);
weights.forEach((m, i) => {
  const top = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const total = top.reduce((s, [, w]) => s + w, 0) || 1;
  let left = 255;
  top.forEach(([b, w], j) => {
    const q = j === top.length - 1 ? left : Math.min(left, Math.round((w / total) * 255));
    left -= q;
    skinIndex[i * 4 + j] = b;
    skinWeight[i * 4 + j] = q;
  });
});

const round = (v) => v.map((x) => +x.toFixed(5));
let head = JSON.stringify({
  vertices: pts.length,
  scale: SCALE,
  triangles: tris.length / 3,
  bones: BONES,
  joints: Object.fromEntries(Object.entries(joints).map(([n, p]) => [n, round(p)])),
  neckCut: +neckCut.toFixed(4),
  ankleCut: +ankleCut.toFixed(4),
});
head = head.padEnd(Math.ceil(head.length / 4) * 4, " ");
const size = Buffer.alloc(4);
size.writeUInt32LE(head.length);
const out = fileURLToPath(new URL("../../../public/models/pandaman-body.bin", import.meta.url));
writeFileSync(
  out,
  Buffer.concat([
    size,
    Buffer.from(head),
    Buffer.from(new Int16Array(pts.flat().map((x) => Math.round(x / SCALE))).buffer),
    Buffer.from(skinIndex.buffer),
    Buffer.from(skinWeight.buffer),
    Buffer.from(new Uint16Array(tris).buffer),
  ]),
);
console.log(head, "\nboîte", [0, 1, 2].map((a) => [Math.min(...pts.map((p) => p[a])), Math.max(...pts.map((p) => p[a]))].map((x) => x.toFixed(3))));
// Repères utiles pour caler le masque et les chaussures.
const slice = (y, xMax = 9) => used.map((i) => verts[i]).filter((v) => Math.abs(v[1] - y) < 0.012 && Math.abs(v[0]) < xMax && v[0] > -0.001);
for (const [n, y] of [["cou", neckCut], ["cheville", ankleCut], ["taille", joints.spine[1]], ["poitrine", joints.chest[1] + 0.12], ["mâchoire", 1.6], ["bouche", 1.63], ["yeux", 1.69], ["front", 1.74], ["semelle", 0.02], ["pied", 0.05]]) {
  const s = slice(y, n === "poitrine" ? 0.2 : 9);
  console.log(n, y.toFixed(3), "x", Math.min(...s.map((v) => v[0])).toFixed(3), Math.max(...s.map((v) => v[0])).toFixed(3), "z", Math.min(...s.map((v) => v[2])).toFixed(3), Math.max(...s.map((v) => v[2])).toFixed(3));
}
