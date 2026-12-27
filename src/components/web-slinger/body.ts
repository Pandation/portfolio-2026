import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Color,
  Group,
  MathUtils,
  MeshPhysicalMaterial,
  Quaternion,
  type Texture,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";

// ---------------------------------------------------------------------------
// Corps de Pandaman : silhouette athlétique, costume noir et blanc.
// - Tronc, membres et mains : anatomie réelle, chargée depuis BODY_URL (corps
//   de base MakeHuman, CC0, préparé par assets-src/web-slinger/body/build.mjs).
// - Masque à oreilles et chaussures : volumes fusionnés dans un champ de
//   distance signée, puis extraits en surface continue (surface nets).
// Tout le costume est peint par shader à partir de repères calculés dans la
// pose de référence (partie du corps, distance le long du membre) : les
// découpes restent nettes à toute distance et suivent le corps sans UV.
// ---------------------------------------------------------------------------

export const BODY_URL = "/models/pandaman-body.bin";

// Hauteur du bassin quand le héros est debout, jambes tendues.
export const HIP_HEIGHT = 0.976;

// Liseré de contre-jour, teinté par le panneau actif (piloté par le Director).
export const heroRim = { value: new Color(0, 0, 0) };

type V3 = [number, number, number];

type BodyFile = {
  vertices: number;
  triangles: number;
  scale: number;
  bones: string[];
  joints: Record<string, V3>;
};

function parseBody(buffer: ArrayBuffer) {
  const size = new Uint32Array(buffer, 0, 1)[0];
  const info: BodyFile = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  let offset = 4 + size;
  const n = info.vertices;
  const packed = new Int16Array(buffer, offset, n * 3);
  offset += packed.byteLength;
  const skinIndex = new Uint8Array(buffer, offset, n * 4);
  offset += n * 4;
  const skinWeight = new Uint8Array(buffer, offset, n * 4);
  offset += n * 4;
  const index = new Uint16Array(buffer, offset, info.triangles * 3);
  return {
    info,
    positions: Float32Array.from(packed, (x) => x * info.scale),
    skinIndex: Uint16Array.from(skinIndex),
    skinWeight: Float32Array.from(skinWeight, (x) => x / 255),
    index,
  };
}

// Chaînes d'os : parent, puis articulation visée. À rotation nulle, chaque
// membre pend le long de -Y ; la pose de référence du fichier (en A) est
// retrouvée en orientant l'os vers l'articulation suivante.
const CHAIN: [name: string, parent: string | null, toward?: string][] = [
  ["hips", null],
  ["spine", "hips"],
  ["chest", "spine"],
  ["head", "chest"],
  ...(["L", "R"] as const).flatMap((s): [string, string, string?][] => [
    [`shoulder${s}`, "chest", `elbow${s}`],
    [`elbow${s}`, `shoulder${s}`, `wrist${s}`],
    [`wrist${s}`, `elbow${s}`, `knuckle${s}`],
    [`hip${s}`, "hips", `knee${s}`],
    [`knee${s}`, `hip${s}`, `ankle${s}`],
    // La cheville garde le pied à plat dans la pose de référence.
    [`ankle${s}`, `knee${s}`],
  ]),
];

function buildSkeleton(info: BodyFile) {
  const joint = (name: string) => {
    const [x, y, z] = info.joints[name.replace(/R$/, "L")];
    return new Vector3(name.endsWith("R") ? -x : x, y, z);
  };
  const down = new Vector3(0, -1, 0);
  const bones = new Map<string, Bone>();
  const world = new Map<string, Quaternion>();
  for (const [name, parent, toward] of CHAIN) {
    const bone = new Bone();
    bone.name = name;
    bone.position.copy(joint(name));
    const q = new Quaternion();
    if (toward) q.setFromUnitVectors(down, joint(toward).sub(joint(name)).normalize());
    world.set(name, q);
    bone.quaternion.copy(q);
    if (parent) {
      const inverse = world.get(parent)!.clone().invert();
      bone.position.sub(joint(parent)).applyQuaternion(inverse);
      bone.quaternion.premultiply(inverse);
      bones.get(parent)!.add(bone);
    }
    bones.set(name, bone);
  }
  // Points de contact : plante des pieds, et paume d'où part la toile.
  for (const s of ["L", "R"]) {
    for (const [name, parent, pos] of [
      [`foot${s}`, `ankle${s}`, [0, -info.joints.ankleL[1], 0.11]],
      [`hand${s}`, `wrist${s}`, [0, -0.1, 0]],
    ] as [string, string, V3][]) {
      const bone = new Bone();
      bone.name = name;
      bone.position.set(...pos);
      bones.get(parent)!.add(bone);
    }
  }
  bones.get("hips")!.updateMatrixWorld(true);
  return bones;
}

// `cut` : plan de coupe horizontal dans le repère de l'os (semelle plate).
type Prim = { bone: string; cut?: number } & (
  | { kind: "cone"; a: V3; b: V3; r1: number; r2: number }
  | { kind: "ell"; c: V3; r: V3 }
);

const cone = (bone: string, a: V3, b: V3, r1: number, r2: number, cut?: number): Prim => ({
  bone,
  kind: "cone",
  a,
  b,
  r1,
  r2,
  cut,
});
const ell = (bone: string, c: V3, r: V3): Prim => ({ bone, kind: "ell", c, r });

function mirror(prims: Prim[]): Prim[] {
  const flip = (v: V3): V3 => [-v[0], v[1], v[2]];
  return prims.map((p) => {
    const bone = p.bone.replace(/L$/, "R");
    return p.kind === "cone" ? { ...p, bone, a: flip(p.a), b: flip(p.b) } : { ...p, bone, c: flip(p.c) };
  });
}

// Coordonnées dans le repère local de chaque os (côté gauche, puis miroir).
const LEFT: Prim[] = [
  // Oreille
  ell("head", [0.072, 0.142, -0.004], [0.041, 0.041, 0.022]),
  // Chaussure montante effilée, à semelle plate
  cone("ankleL", [0, -0.034, -0.026], [0.003, -0.042, 0.06], 0.041, 0.041, -0.0745),
  cone("ankleL", [0.003, -0.042, 0.06], [0.008, -0.049, 0.165], 0.041, 0.031, -0.0745),
  cone("kneeL", [0, -0.35, -0.002], [0, -0.45, 0.002], 0.05, 0.043),
];

const PARTS: Prim[] = [
  ...LEFT,
  ...mirror(LEFT),
  // Masque : crâne, mâchoire fine, ourlet du cou
  ell("head", [0, 0.046, 0.008], [0.092, 0.106, 0.106]),
  ell("head", [0, -0.022, 0.032], [0.066, 0.073, 0.078]),
  cone("head", [0, -0.02, -0.014], [0, -0.078, -0.026], 0.06, 0.064),
];

// --- Distances signées (Inigo Quilez) --------------------------------------

function sdRoundCone(px: number, py: number, pz: number, p: Extract<Prim, { kind: "cone" }>) {
  const [ax, ay, az] = p.a;
  const bax = p.b[0] - ax;
  const bay = p.b[1] - ay;
  const baz = p.b[2] - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = p.r1 - p.r2;
  const a2 = l2 - rr * rr;
  const il2 = 1 / l2;
  const pax = px - ax;
  const pay = py - ay;
  const paz = pz - az;
  const y = pax * bax + pay * bay + paz * baz;
  const z = y - l2;
  const xx = pax * l2 - bax * y;
  const xy = pay * l2 - bay * y;
  const xz = paz * l2 - baz * y;
  const x2 = xx * xx + xy * xy + xz * xz;
  const y2 = y * y * l2;
  const z2 = z * z * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(z) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - p.r2;
  if (Math.sign(y) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - p.r1;
  return (Math.sqrt(x2 * a2 * il2) + y * rr) * il2 - p.r1;
}

function sdEllipsoid(px: number, py: number, pz: number, p: Extract<Prim, { kind: "ell" }>) {
  const x = px - p.c[0];
  const y = py - p.c[1];
  const z = pz - p.c[2];
  const [rx, ry, rz] = p.r;
  const k0 = Math.hypot(x / rx, y / ry, z / rz);
  const k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

// Marge des boîtes englobantes : au-delà, un volume n'influence plus rien.
const PAD = 0.07;

type Compiled = {
  prim: Prim;
  inv: number[];
  boneIndex: number;
  min: V3;
  max: V3;
};

function compile(prims: Prim[], bones: Map<string, Bone>, order: string[]): Compiled[] {
  return prims.map((prim) => {
    const bone = bones.get(prim.bone)!;
    const world = bone.matrixWorld;
    const inv = new Matrix4().copy(world).invert().elements;
    // Boîte englobante en espace modèle.
    const pts =
      prim.kind === "cone"
        ? [prim.a, prim.b]
        : [prim.c];
    const pad = (prim.kind === "cone" ? Math.max(prim.r1, prim.r2) : Math.max(...prim.r)) + PAD;
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) {
      const w = new Vector3(...p).applyMatrix4(world);
      const arr = [w.x, w.y, w.z];
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], arr[i] - pad);
        max[i] = Math.max(max[i], arr[i] + pad);
      }
    }
    return { prim, inv: Array.from(inv), boneIndex: order.indexOf(prim.bone), min, max };
  });
}

function evalPrim(c: Compiled, x: number, y: number, z: number) {
  const e = c.inv;
  const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
  const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
  const lz = e[2] * x + e[6] * y + e[10] * z + e[14];
  const d = c.prim.kind === "cone" ? sdRoundCone(lx, ly, lz, c.prim) : sdEllipsoid(lx, ly, lz, c.prim);
  return c.prim.cut === undefined ? d : smax(d, c.prim.cut - ly, 0.006);
}

// `cell` : finesse de la grille ; `smooth` : rayon de fusion des volumes.
type Field = { compiled: Compiled[]; cell: number; smooth: number };

// Distance au volume fusionné, en un point quelconque.
function evalField(field: Field, x: number, y: number, z: number) {
  let d = 1;
  for (const c of field.compiled) {
    if (x < c.min[0] || y < c.min[1] || z < c.min[2] || x > c.max[0] || y > c.max[1] || z > c.max[2]) continue;
    d = smin(d, evalPrim(c, x, y, z), field.smooth);
  }
  return d;
}

function gradient(field: Field, x: number, y: number, z: number, out: Vector3) {
  const e = 0.003;
  return out
    .set(
      evalField(field, x + e, y, z) - evalField(field, x - e, y, z),
      evalField(field, x, y + e, z) - evalField(field, x, y - e, z),
      evalField(field, x, y, z + e) - evalField(field, x, y, z - e),
    )
    .normalize();
}

// --- Surface nets ------------------------------------------------------------

const CUBE_EDGES: [number, number][] = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

function polygonize(shape: Field) {
  const { compiled, cell: CELL, smooth } = shape;
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const c of compiled) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], c.min[i]);
      max[i] = Math.max(max[i], c.max[i]);
    }
  }
  const nx = Math.ceil((max[0] - min[0]) / CELL) + 1;
  const ny = Math.ceil((max[1] - min[1]) / CELL) + 1;
  const nz = Math.ceil((max[2] - min[2]) / CELL) + 1;
  const field = new Float32Array(nx * ny * nz).fill(1);
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);

  // Chaque volume ne met à jour que les points de sa boîte englobante.
  for (const c of compiled) {
    const x0 = Math.max(0, Math.floor((c.min[0] - min[0]) / CELL));
    const y0 = Math.max(0, Math.floor((c.min[1] - min[1]) / CELL));
    const z0 = Math.max(0, Math.floor((c.min[2] - min[2]) / CELL));
    const x1 = Math.min(nx - 1, Math.ceil((c.max[0] - min[0]) / CELL));
    const y1 = Math.min(ny - 1, Math.ceil((c.max[1] - min[1]) / CELL));
    const z1 = Math.min(nz - 1, Math.ceil((c.max[2] - min[2]) / CELL));
    for (let z = z0; z <= z1; z++) {
      const wz = min[2] + z * CELL;
      for (let y = y0; y <= y1; y++) {
        const wy = min[1] + y * CELL;
        for (let x = x0; x <= x1; x++) {
          const i = idx(x, y, z);
          field[i] = smin(field[i], evalPrim(c, min[0] + x * CELL, wy, wz), smooth);
        }
      }
    }
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const cellVertex = new Int32Array(nx * ny * nz).fill(-1);
  const corner = new Float32Array(8);

  for (let z = 0; z < nz - 1; z++) {
    for (let y = 0; y < ny - 1; y++) {
      for (let x = 0; x < nx - 1; x++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const v = field[idx(x + (c & 1), y + ((c >> 1) & 1), z + ((c >> 2) & 1))];
          corner[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (const [a, b] of CUBE_EDGES) {
          const fa = corner[a];
          const fb = corner[b];
          if (fa < 0 === fb < 0) continue;
          const t = fa / (fa - fb);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t;
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
          n++;
        }
        const vi = positions.length / 3;
        positions.push(min[0] + (x + sx / n) * CELL, min[1] + (y + sy / n) * CELL, min[2] + (z + sz / n) * CELL);
        cellVertex[idx(x, y, z)] = vi;

        // Une face par arête de grille traversée par la surface, partagée
        // par les quatre cellules qui l'entourent (déjà visitées).
        const p = [x, y, z];
        for (let a = 0; a < 3; a++) {
          const j = (a + 1) % 3;
          const k = (a + 2) % 3;
          if (p[j] === 0 || p[k] === 0) continue;
          const inside0 = corner[0] < 0;
          const inside1 = corner[1 << a] < 0;
          if (inside0 === inside1) continue;
          const off = (dj: number, dk: number) => {
            const q = [x, y, z];
            q[j] -= dj;
            q[k] -= dk;
            return cellVertex[idx(q[0], q[1], q[2])];
          };
          const v0 = vi;
          const v1 = off(1, 0);
          const v2 = off(1, 1);
          const v3 = off(0, 1);
          if (v1 < 0 || v2 < 0 || v3 < 0) continue;
          // Orientation : normale sortante dirigée de l'intérieur vers l'extérieur.
          if (inside0) indices.push(v0, v1, v2, v0, v2, v3);
          else indices.push(v0, v2, v1, v0, v3, v2);
        }
      }
    }
  }

  return { positions, indices };
}

// --- Assemblage ----------------------------------------------------------------

export type Body = {
  object: Group;
  dispose: () => void;
};

type Skinned = {
  positions: ArrayLike<number>;
  normals?: Float32Array;
  skinIndex: Uint16Array;
  skinWeight: Float32Array;
  index: ArrayLike<number>;
};

// Surface d'un champ : sommets recalés sur l'isosurface, normales exactes.
function surface(field: Field, boneCount: number): Skinned {
  const { positions, indices } = polygonize(field);
  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const boneScore = new Float32Array(boneCount);
  const n = new Vector3();

  for (let v = 0; v < count; v++) {
    for (let step = 0; step < 2; step++) {
      const [px, py, pz] = [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
      gradient(field, px, py, pz, n);
      const d = MathUtils.clamp(evalField(field, px, py, pz), -field.cell / 2, field.cell / 2);
      positions[v * 3] -= n.x * d;
      positions[v * 3 + 1] -= n.y * d;
      positions[v * 3 + 2] -= n.z * d;
    }
    const x = positions[v * 3];
    const y = positions[v * 3 + 1];
    const z = positions[v * 3 + 2];
    gradient(field, x, y, z, n).toArray(normals, v * 3);

    // Poids : les volumes les plus proches de chaque sommet.
    boneScore.fill(0);
    for (const c of field.compiled) {
      const d = Math.max(evalPrim(c, x, y, z), 0);
      boneScore[c.boneIndex] = Math.max(boneScore[c.boneIndex], Math.exp(-d / 0.02));
    }
    const best = Array.from(boneScore, (score, i) => [score, i])
      .sort((a, b) => b[0] - a[0])
      .slice(0, 4);
    const total = best.reduce((sum, [score]) => sum + score, 0) || 1;
    best.forEach(([score, i], k) => {
      skinIndex[v * 4 + k] = i;
      skinWeight[v * 4 + k] = score / total;
    });
  }
  return { positions, normals, skinIndex, skinWeight, index: indices };
}

const ARM = ["shoulder", "elbow", "wrist"];
const LEG = ["hip", "knee", "ankle"];

// Ajoute les repères du costume : aPart (bras, jambe, tête) et aLimb (distance
// depuis l'épaule ou la hanche, puis écart à l'axe vers l'extérieur et l'avant).
function toGeometry(data: Skinned, bones: Map<string, Bone>, order: string[]) {
  const count = data.positions.length / 3;
  const part = new Float32Array(count * 3);
  const limb = new Float32Array(count * 3);
  const inverse = order.map((name) => bones.get(name)!.matrixWorld.clone().invert());
  const start = order.map((name) => {
    const chain = [ARM, LEG].find((c) => c.includes(name.slice(0, -1)));
    if (!chain) return 0;
    const side = name.slice(-1);
    return chain
      .slice(1, chain.indexOf(name.slice(0, -1)) + 1)
      .reduce((sum, joint) => sum + bones.get(joint + side)!.position.length(), 0);
  });
  const p = new Vector3();
  for (let v = 0; v < count; v++) {
    let dominant = -1;
    let best = 0;
    for (let k = 0; k < 4; k++) {
      const bone = data.skinIndex[v * 4 + k];
      const weight = data.skinWeight[v * 4 + k];
      const base = order[bone].slice(0, -1);
      const slot = ARM.includes(base) ? 0 : LEG.includes(base) ? 1 : order[bone] === "head" ? 2 : -1;
      if (slot >= 0) part[v * 3 + slot] += weight;
      if ((slot === 0 || slot === 1) && weight > best) [best, dominant] = [weight, bone];
    }
    if (dominant < 0) continue;
    p.set(data.positions[v * 3], data.positions[v * 3 + 1], data.positions[v * 3 + 2]).applyMatrix4(inverse[dominant]);
    limb.set([start[dominant] - p.y, order[dominant].endsWith("R") ? -p.x : p.x, p.z], v * 3);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(data.skinIndex, 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute(data.skinWeight, 4));
  geometry.setAttribute("aPart", new Float32BufferAttribute(part, 3));
  geometry.setAttribute("aLimb", new Float32BufferAttribute(limb, 3));
  geometry.setIndex(Array.from(data.index));
  if (data.normals) geometry.setAttribute("normal", new Float32BufferAttribute(data.normals, 3));
  else geometry.computeVertexNormals();
  return geometry;
}

export function buildBody(file: ArrayBuffer, envMap: Texture | null = null): Body {
  const { info, positions, skinIndex, skinWeight, index } = parseBody(file);
  const bones = buildSkeleton(info);
  const order = info.bones;
  const parts = surface({ compiled: compile(PARTS, bones, order), cell: 0.0072, smooth: 0.028 }, order.length);
  const geometries = [
    toGeometry({ positions, skinIndex, skinWeight, index }, bones, order),
    toGeometry(parts, bones, order),
  ];
  const material = suitMaterial(bones, envMap);
  const skeleton = new Skeleton(order.map((name) => bones.get(name)!));
  const object = new Group();
  object.add(bones.get("hips")!);
  for (const geometry of geometries) {
    const mesh = new SkinnedMesh(geometry, material);
    mesh.frustumCulled = false;
    object.add(mesh);
    mesh.bind(skeleton);
  }

  return {
    object,
    dispose: () => {
      geometries.forEach((geometry) => geometry.dispose());
      material.dispose();
      skeleton.dispose();
    },
  };
}

// --- Costume -------------------------------------------------------------------

// Découpes en noir et blanc façon panda, emblèmes yin yang, puis ombrage en
// aplats (« cel shading ») avec un reflet coloré franc sur les noirs.
function suitMaterial(bones: Map<string, Bone>, envMap: Texture | null) {
  const at = (name: string) => new Vector3().setFromMatrixPosition(bones.get(name)!.matrixWorld);
  const material = new MeshPhysicalMaterial({
    roughness: 0.7,
    specularIntensity: 0.35,
    sheen: 0.3,
    sheenRoughness: 0.45,
    sheenColor: new Color("#6a5cff"),
    envMap,
    envMapIntensity: 0.25,
  });
  // Relevés tout de suite : le shader n'est compilé qu'une fois le héros en pose.
  const uniforms = {
    uRim: heroRim,
    uHips: { value: at("hips") },
    uChest: { value: at("chest") },
    uHead: { value: at("head") },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 aPart;\nattribute vec3 aLimb;\nvarying vec3 vPart;\nvarying vec3 vLimb;\nvarying vec3 vRest;\nvarying vec3 vRestN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;\nvRestN = normal;\nvPart = aPart;\nvLimb = aLimb;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vRest;
varying vec3 vRestN;
uniform vec3 uRim;
uniform vec3 uHips;
uniform vec3 uChest;
uniform vec3 uHead;
varying vec3 vPart;
varying vec3 vLimb;

// 1 à l'intérieur (d < 0), bord d'un pixel quelle que soit la distance.
float inside(float d) {
  float w = max(fwidth(d), 0.0004);
  return 1.0 - smoothstep(-w, w, d);
}
float ellipse(vec2 p, float angle, vec2 radii) {
  p = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * p;
  return (length(p / radii) - 1.0) * min(radii.x, radii.y);
}
// Yin yang de rayon 1 : 1 = blanc, 0 = noir.
float yinYang(vec2 p) {
  float white = inside(-p.x);
  white = max(white, inside(length(p - vec2(0.0, 0.5)) - 0.5));
  white = min(white, 1.0 - inside(length(p + vec2(0.0, 0.5)) - 0.5));
  white = min(white, 1.0 - inside(length(p - vec2(0.0, 0.5)) - 0.15));
  return max(white, inside(length(p + vec2(0.0, 0.5)) - 0.15));
}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
// Le costume est symétrique : on ne décrit que le côté gauche.
vec3 p = vec3(abs(vRest.x), vRest.yz);
float isFront = step(0.0, vRestN.z);

float arm = inside(0.5 - vPart.x);
float leg = inside(0.5 - vPart.y);
float t = vLimb.x;

// Plastron blanc en V : large sous les épaules, pointe au bassin, flancs noirs.
float yoke = uChest.y - 0.005 + p.x * 0.95;
float rise = p.y - uHips.y - 0.005;
float panel = min(rise * 0.95, 0.07 + max(rise - 0.074, 0.0) * 0.36);
float white = inside(p.y - yoke) * inside(p.x - panel);
// Coutures à l'encre : ligne centrale et pinces qui suivent le V.
float seam = max(inside(p.x - 0.0016), inside(abs(p.x - panel * 0.58) - 0.0013));
white *= (1.0 - seam * 0.75) * (1.0 - arm) * (1.0 - leg);

// Trois griffures sur l'extérieur de l'avant-bras, un bracelet au poignet.
float claw = 0.0;
for (int i = 0; i < 3; i++) {
  float c = 0.35 + float(i) * 0.038;
  float taper = 0.009 * (1.0 - pow(abs(vLimb.z) / 0.042, 2.0));
  claw = max(claw, inside(abs(t - c - vLimb.z * 0.55) - taper));
}
white = max(white, arm * claw * step(0.004, vLimb.y));
white = max(white, arm * inside(abs(t - 0.505) - 0.006));

// Jambes : liseré extérieur, revers et chaussures à semelle blanche.
float stripe = inside(abs(vLimb.z - 0.004) - 0.009) * step(0.0, vLimb.y) * step(t, 0.78) * inside(0.06 - t);
float cuff = inside(abs(p.y - 0.19 + (p.z - 0.02) * 0.4) - 0.007);
float sole = inside(p.y - 0.016);
float toe = inside(0.15 - p.z + (p.y - 0.03) * 0.6) * step(p.y, 0.12);
white = max(white, leg * max(max(stripe, cuff), max(sole, toe)));

// Emblème : grand yin yang entre les omoplates, plus petit sur la poitrine.
float radius = mix(0.1, 0.064, isFront);
vec2 e = (vRest.xy - vec2(0.0, uChest.y + mix(0.142, 0.16, isFront))) / radius;
if (isFront < 0.5) e.x = -e.x;
float torso = (1.0 - arm) * (1.0 - leg);
white = mix(white, 1.0, inside(length(e) - 1.13) * torso);
white = mix(white, yinYang(e), inside(length(e) - 1.0) * torso);

// Masque : blanc, oreilles noires, taches et yeux.
vec2 face = p.xy - uHead.xy;
float mask = inside(0.5 - vPart.z) * inside(uHead.y - 0.074 - p.y - (p.z - uHead.z) * 0.25);
white = mix(white, 0.0, inside(0.5 - vPart.z));
float ear = inside((length((p - uHead - vec3(0.072, 0.142, -0.004)) / vec3(0.046, 0.047, 0.029)) - 1.0) * 0.04);
white = mix(white, 1.0 - ear, mask);
float faceSide = mask * isFront * step(uHead.z + 0.02, p.z);
float patch_ = inside(ellipse(face - vec2(0.041, 0.034), 0.5, vec2(0.031, 0.044)));
// Œil : amande large, coupée par un sourcil oblique.
float eyeD = max(ellipse(face - vec2(0.04, 0.034), -0.35, vec2(0.0255, 0.021)), face.y - 0.036 - face.x * 0.28);
float lens = inside(eyeD) * faceSide;
float nose = inside(ellipse(vec2(face.x, face.y + 0.012), 0.0, vec2(0.0115, 0.0072)));
white = mix(white, 0.0, max(patch_, nose) * faceSide);
white = max(white, lens);

diffuseColor.rgb = mix(vec3(0.016, 0.014, 0.026), vec3(0.88, 0.87, 0.9), white);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.75, 0.8, 1.0) * lens * 0.5;
// Contre-jour franc, plus large sur les noirs : il dessine la silhouette.
float facing = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
float rimEdge = mix(0.3, 0.22, white);
float rimF = 1.0 - smoothstep(rimEdge - 0.04, rimEdge, facing);
// Reflet d'encre bleutée sur les noirs : il révèle les muscles.
float shine = smoothstep(0.66, 0.7, dot(normal, normalize(vec3(-0.45, 0.65, 0.62))));
totalEmissiveRadiance += vec3(0.035, 0.03, 0.085) * shine * (1.0 - white);
totalEmissiveRadiance += (uRim * 0.7 + vec3(0.09, 0.04, 0.16)) * rimF;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// Aplats : l'intensité est ramenée à quelques paliers aux bords nets.
float lum = max(dot(outgoingLight, vec3(0.3, 0.55, 0.15)), 1e-4);
float level = sqrt(lum) * 5.0;
float flat_ = (floor(level) + smoothstep(0.42, 0.58, fract(level))) / 5.0;
outgoingLight *= mix(1.0, flat_ * flat_ / lum, 0.75);
#include <opaque_fragment>`,
      );
  };
  return material;
}
