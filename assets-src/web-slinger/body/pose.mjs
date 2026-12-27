// Met le corps MakeHuman dans la pose exacte de l'image : chaque os est
// orienté et étiré pour relier les articulations relevées sur l'image.
// La transformation de chaque sommet est conservée : on travaille la forme
// dans cette pose (« pose image »), puis on revient à la pose en A d'origine,
// bras à 45°, bien meilleure pour l'animation.
import { unproject } from "./camera.mjs";
import { BONES } from "./makehuman.mjs";
import { add, align, apply, around, compose, cross, IDENTITY, invert, len, mul, norm, rotate, smooth, stretch, sub, translate, uniform } from "./vec.mjs";

// Articulations du côté gauche, relevées sur l'image : [dx, y] en pixels, puis
// profondeur en mètres (de face, elle se déduit de la longueur des membres).
const TARGET = {
  shoulder: [115, 219, 0.012],
  elbow: [165, 366, -0.018],
  wrist: [212, 487, 0.1],
  hip: [52, 470, 0],
  knee: [91, 712, 0.036],
  ankle: [114, 936, 0.016],
};
// Main réglée sur la silhouette de l'image : pronation de
// l'avant-bras, resserrement des doigts, flexion des phalanges, pouce.
export const HAND = { twist: 0.6, close: 0, curl: 0.91, thumb: -0.02, thumbCurl: -0.23, dx: 227.9, dy: 531.6, dz: 0.138, scale: 1.06 };
// Flexion des trois phalanges, de l'index à l'auriculaire.
const CURL = { 2: [0.25, 0.35, 0.2], 3: [0.32, 0.42, 0.25], 4: [0.38, 0.45, 0.28], 5: [0.42, 0.42, 0.25] };
const CLOSE = { 2: 1, 3: 0.25, 4: -0.5, 5: -1.2 };

function curlFingers({ verts, raw, joint }, hand) {
  const wrist = joint("wrist.L");
  const palm = norm(cross(sub(joint("finger5-1.L"), wrist), sub(joint("finger2-1.L"), wrist)));
  const moves = new Map();
  const fingers = Object.entries(CURL).map(([f, angles]) => [f, angles.map((a) => a * hand.curl), hand.close * CLOSE[f]]);
  fingers.push(["1", [hand.thumb, hand.thumbCurl, hand.thumbCurl], 0]);
  for (const [finger, angles, close] of fingers) {
    let m = IDENTITY;
    angles.forEach((angle, k) => {
      const name = `finger${finger}-${k + 1}.L`;
      const dir = sub(joint(name, "tail"), joint(name));
      // Le pouce se replie vers l'index, les doigts vers la paume.
      const axis = finger === "1" ? palm : cross(dir, palm);
      if (k === 0 && close) m = around(rotate(palm, close), joint(name));
      m = compose(m, around(rotate(axis, angle), joint(name)));
      for (const [i, w] of raw[name]) (moves.get(i) ?? moves.set(i, []).get(i)).push([m, w]);
    });
  }
  for (const [i, list] of moves) {
    const p = verts[i];
    const rest = 1 - list.reduce((s, [, w]) => s + w, 0);
    let q = p.map((x) => x * rest);
    for (const [m, w] of list) q = add(q, apply(m, p).map((x) => x * w));
    verts[i] = q;
  }
}

// Transformation d'un os ; le côté droit est le miroir du gauche.
const FLIP = [1, -1, -1, -1, -1, 1, 1, 1, -1, 1, 1, 1];
const sided = (transforms, name) => {
  const m = transforms[name.replace(/R$/, "L")] ?? IDENTITY;
  return name.endsWith("R") ? m.map((x, i) => x * FLIP[i]) : m;
};

export function poseBody(body, hand = HAND) {
  curlFingers(body, hand);
  const { joint, skin, verts } = body;
  const bind = {
    shoulder: joint("upperarm01.L"),
    elbow: joint("lowerarm01.L"),
    wrist: joint("wrist.L"),
    knuckle: joint("finger3-1.L"),
    hip: joint("upperleg01.L"),
    knee: joint("lowerleg01.L"),
    ankle: joint("foot.L"),
  };
  const image = Object.fromEntries(Object.entries({ ...TARGET, knuckle: [hand.dx, hand.dy, hand.dz] }).map(([n, [dx, y, z]]) => [n, unproject(dx, y, z)]));

  const segment = (from, to, parent = IDENTITY) => {
    const d0 = sub(bind[to], bind[from]);
    const d1 = sub(image[to], image[from]);
    const turned = compose(align(apply(parent, d0).map((x, k) => x - parent[k * 4 + 3]), d1), [...parent.slice(0, 3), 0, ...parent.slice(4, 7), 0, ...parent.slice(8, 11), 0]);
    const k = len(d1) / len(d0);
    const m = compose(turned, stretch(d0, k));
    return { m: compose(translate(image[from]), compose(m, translate(bind[from].map((x) => -x)))), turned };
  };
  const shoulder = segment("shoulder", "elbow");
  const elbow = segment("elbow", "wrist", shoulder.turned);
  const wrist = segment("wrist", "knuckle", elbow.turned);
  // La main garde ses proportions (pas d'étirement).
  wrist.m = compose(translate(image.wrist), compose(wrist.turned, compose(uniform(hand.scale), translate(bind.wrist.map((x) => -x)))));
  const hip = segment("hip", "knee");
  const knee = segment("knee", "ankle", hip.turned);
  const transforms = {
    shoulderL: shoulder.m,
    elbowL: elbow.m,
    wristL: wrist.m,
    hipL: hip.m,
    kneeL: knee.m,
    ankleL: compose(translate(image.ankle), translate(bind.ankle.map((x) => -x))),
  };

  const axis = sub(bind.wrist, bind.elbow);
  const matrices = verts.map((p, i) => {
    let m = new Array(12).fill(0);
    let forearm = 0;
    let total = 0;
    for (const [b, w] of skin[i]) {
      const t = sided(transforms, BONES[b]);
      m = m.map((x, k) => x + t[k] * w);
      total += w;
      if (BONES[b] === "elbowL" || BONES[b] === "wristL") forearm += w;
    }
    if (!total) return IDENTITY;
    m = m.map((x) => x / total);
    if (forearm > 0.01) {
      const d = sub(p, bind.elbow);
      const t = (d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]) / len(axis) ** 2;
      m = compose(m, around(rotate(axis, hand.twist * smooth(0.15, 1, t)), bind.elbow));
    }
    return m;
  });
  // Squelette final : longueurs de membres de l'image, directions d'origine.
  const joints = { ...bind, shoulder: image.shoulder, hip: image.hip };
  for (const [from, to] of [["shoulder", "elbow"], ["elbow", "wrist"], ["wrist", "knuckle"], ["hip", "knee"], ["knee", "ankle"]]) {
    const d = sub(bind[to], bind[from]);
    joints[to] = add(joints[from], mul(d, len(sub(image[to], image[from])) / len(d)));
  }
  const rigid = {};
  for (const [bone, turned] of Object.entries({ shoulder: shoulder.turned, elbow: elbow.turned, wrist: wrist.turned, hip: hip.turned, knee: knee.turned, ankle: IDENTITY })) {
    rigid[`${bone}L`] = compose(translate(image[bone]), compose(turned, translate(mul(joints[bone], -1))));
  }
  // Ramène un point de la pose image à la pose du squelette final.
  const unpose = (p, weights) => {
    let m = new Array(12).fill(0);
    let total = 0;
    for (const [b, w] of weights) {
      const t = sided(rigid, BONES[b]);
      m = m.map((x, k) => x + t[k] * w);
      total += w;
    }
    return total ? apply(invert(m.map((x) => x / total)), p) : p;
  };
  return { joints, image, rigid, unpose, posed: verts.map((p, i) => apply(matrices[i], p)) };
}
