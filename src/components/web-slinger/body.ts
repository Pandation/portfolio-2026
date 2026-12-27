import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Color,
  Group,
  MathUtils,
  MeshPhysicalMaterial,
  type Texture,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { SHIRT_COLOR, shirtBackTexture, shirtFrontTexture } from "./textures";

// ---------------------------------------------------------------------------
// Corps du Web Slinger : un panda kawaii en t-shirt, généré en code.
// 1. un squelette (mêmes noms d'articulations que les poses) mis en A-pose ;
// 2. des volumes ronds attachés aux os, fusionnés par union lisse dans un
//    champ de distance signée : un champ pour le pelage, un pour le t-shirt ;
// 3. extraction d'une surface continue (surface nets), recalée sur le champ,
//    avec des normales exactes (gradient) pour un rendu sans facettes ;
// 4. poids de skinning déduits des volumes les plus proches.
// Le visage et les impressions du t-shirt sont peints par shader dans
// l'espace de la pose de référence : ils suivent le corps sans UV.
// ---------------------------------------------------------------------------

export const HIP_HEIGHT = 0.35;

// Liseré de contre-jour, teinté par le panneau actif (piloté par le Director).
export const heroRim = { value: new Color(0, 0, 0) };

type V3 = [number, number, number];

type BoneSpec = { name: string; parent?: string; pos: V3; bind?: V3 };

// Pose de référence en A : bras écartés pour ne pas fusionner avec le buste.
// Les poses du Director remplacent ces rotations, la géométrie suit.
const BONES: BoneSpec[] = [
  { name: "hips", pos: [0, HIP_HEIGHT, 0] },
  { name: "spine", parent: "hips", pos: [0, 0.08, 0] },
  { name: "chest", parent: "spine", pos: [0, 0.14, 0] },
  { name: "head", parent: "chest", pos: [0, 0.14, 0] },
  { name: "shoulderL", parent: "chest", pos: [0.165, 0.065, 0], bind: [0, 0, 0.85] },
  { name: "elbowL", parent: "shoulderL", pos: [0, -0.14, 0] },
  { name: "handL", parent: "elbowL", pos: [0, -0.16, 0] },
  { name: "shoulderR", parent: "chest", pos: [-0.165, 0.065, 0], bind: [0, 0, -0.85] },
  { name: "elbowR", parent: "shoulderR", pos: [0, -0.14, 0] },
  { name: "handR", parent: "elbowR", pos: [0, -0.16, 0] },
  { name: "hipL", parent: "hips", pos: [0.115, -0.03, 0], bind: [0, 0, 0.1] },
  { name: "kneeL", parent: "hipL", pos: [0, -0.15, 0] },
  { name: "footL", parent: "kneeL", pos: [0, -0.17, 0] },
  { name: "hipR", parent: "hips", pos: [-0.115, -0.03, 0], bind: [0, 0, -0.1] },
  { name: "kneeR", parent: "hipR", pos: [0, -0.15, 0] },
  { name: "footR", parent: "kneeR", pos: [0, -0.17, 0] },
];

const WHITE: V3 = [0.86, 0.85, 0.83];
const BLACK: V3 = [0.022, 0.021, 0.026];

// `cut` : plan de coupe horizontal dans le repère de l'os (bout de manche).
type Prim = { bone: string; color: V3; cut?: number } & (
  | { kind: "cone"; a: V3; b: V3; r1: number; r2: number }
  | { kind: "ell"; c: V3; r: V3 }
);

const cone = (bone: string, color: V3, a: V3, b: V3, r1: number, r2: number): Prim => ({
  bone,
  color,
  kind: "cone",
  a,
  b,
  r1,
  r2,
});
const ell = (bone: string, color: V3, c: V3, r: V3): Prim => ({ bone, color, kind: "ell", c, r });

function mirror(prims: Prim[]): Prim[] {
  const flip = (v: V3): V3 => [-v[0], v[1], v[2]];
  return prims.map((p) => {
    const bone = p.bone.replace(/L$/, "R");
    return p.kind === "cone" ? { ...p, bone, a: flip(p.a), b: flip(p.b) } : { ...p, bone, c: flip(p.c) };
  });
}

// Coordonnées dans le repère local de chaque os.
const LEFT: Prim[] = [
  // Bras dodus et patte ronde
  cone("shoulderL", BLACK, [0, 0, 0], [0, -0.14, 0], 0.07, 0.066),
  cone("elbowL", BLACK, [0, 0, 0], [0, -0.13, 0], 0.066, 0.07),
  ell("elbowL", BLACK, [0, -0.15, 0.006], [0.076, 0.076, 0.072]),
  // Jambes courtes et gros pieds
  cone("hipL", BLACK, [0, 0, 0], [0, -0.15, 0], 0.106, 0.092),
  cone("kneeL", BLACK, [0, 0, 0], [0, -0.09, 0], 0.092, 0.084),
  ell("kneeL", BLACK, [0, -0.1, 0.04], [0.094, 0.071, 0.132]),
  // Oreille et joue
  ell("head", BLACK, [0.215, 0.45, -0.02], [0.098, 0.096, 0.052]),
  ell("head", WHITE, [0.13, 0.165, 0.07], [0.165, 0.13, 0.17]),
];

const FUR: Prim[] = [
  ...LEFT,
  ...mirror(LEFT),
  // Ventre en poire, épaules noires, bassin et petite queue sous l'ourlet
  ell("spine", WHITE, [0, 0.03, 0], [0.225, 0.215, 0.195]),
  ell("chest", BLACK, [0, 0.01, 0], [0.19, 0.15, 0.16]),
  ell("hips", BLACK, [0, -0.06, 0], [0.17, 0.11, 0.16]),
  ell("hips", WHITE, [0, -0.115, -0.19], [0.064, 0.06, 0.06]),
  // Grosse tête, museau, truffe
  ell("head", WHITE, [0, 0.24, 0], [0.305, 0.262, 0.27]),
  ell("head", WHITE, [0, 0.158, 0.195], [0.105, 0.078, 0.092]),
  ell("head", BLACK, [0, 0.19, 0.288], [0.033, 0.022, 0.02]),
];

const SLEEVE: Prim = { ...cone("shoulderL", WHITE, [0, 0.02, 0], [0, -0.2, 0], 0.09, 0.108), cut: -0.125 };

// Le t-shirt : le buste épaissi, deux manches, un ourlet droit (HEM_Y).
const SHIRT: Prim[] = [
  SLEEVE,
  ...mirror([SLEEVE]),
  ell("spine", WHITE, [0, 0.03, 0], [0.25, 0.245, 0.22]),
  ell("chest", WHITE, [0, 0.01, 0], [0.21, 0.17, 0.182]),
  cone("hips", WHITE, [0, 0.04, 0], [0, -0.1, 0], 0.225, 0.228),
];
const HEM_Y = 0.262;

const SMOOTH = 0.034;
const CELL = 0.0095;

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
    const pad = (prim.kind === "cone" ? Math.max(prim.r1, prim.r2) : Math.max(...prim.r)) + SMOOTH + 0.04;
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
  return c.prim.cut === undefined ? d : smax(d, c.prim.cut - ly, 0.014);
}

type Field = { compiled: Compiled[]; hem?: number };

const trim = (field: Field, d: number, y: number) =>
  field.hem === undefined ? d : smax(d, field.hem - y, 0.014);

// Distance au volume fusionné, en un point quelconque.
function evalField(field: Field, x: number, y: number, z: number) {
  let d = 1;
  for (const c of field.compiled) {
    if (x < c.min[0] || y < c.min[1] || z < c.min[2] || x > c.max[0] || y > c.max[1] || z > c.max[2]) continue;
    d = smin(d, evalPrim(c, x, y, z), SMOOTH);
  }
  return trim(field, d, y);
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
  const { compiled } = shape;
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
          field[i] = smin(field[i], evalPrim(c, min[0] + x * CELL, wy, wz), SMOOTH);
        }
      }
    }
  }

  if (shape.hem !== undefined) {
    for (let i = 0; i < field.length; i++) {
      field[i] = trim(shape, field[i], min[1] + (Math.floor(i / nx) % ny) * CELL);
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

// Surface d'un champ : sommets recalés sur l'isosurface, normales exactes.
function buildGeometry(field: Field, boneCount: number, hiddenBy?: Field) {
  const { positions, indices } = polygonize(field);
  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const boneScore = new Float32Array(boneCount);
  const n = new Vector3();

  for (let v = 0; v < count; v++) {
    for (let step = 0; step < 2; step++) {
      const [px, py, pz] = [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]];
      gradient(field, px, py, pz, n);
      const d = MathUtils.clamp(evalField(field, px, py, pz), -CELL / 2, CELL / 2);
      positions[v * 3] -= n.x * d;
      positions[v * 3 + 1] -= n.y * d;
      positions[v * 3 + 2] -= n.z * d;
    }
    const x = positions[v * 3];
    const y = positions[v * 3 + 1];
    const z = positions[v * 3 + 2];
    gradient(field, x, y, z, n).toArray(normals, v * 3);

    // Poids et couleurs : les volumes les plus proches de chaque sommet.
    boneScore.fill(0);
    let cw = 0;
    const color = [0, 0, 0];
    for (const c of field.compiled) {
      const d = Math.max(evalPrim(c, x, y, z), 0);
      boneScore[c.boneIndex] = Math.max(boneScore[c.boneIndex], Math.exp(-d / 0.03));
      const wc = Math.exp(-d / 0.0035);
      for (let i = 0; i < 3; i++) color[i] += c.prim.color[i] * wc;
      cw += wc;
    }
    colors.set(color.map((c) => c / cw), v * 3);

    const best = Array.from(boneScore, (score, i) => [score, i])
      .sort((a, b) => b[0] - a[0])
      .slice(0, 4);
    const total = best.reduce((sum, [score]) => sum + score, 0) || 1;
    best.forEach(([score, i], k) => {
      skinIndex[v * 4 + k] = i;
      skinWeight[v * 4 + k] = score / total;
    });
  }

  // Le pelage caché sous le t-shirt est retiré : il ne peut pas le traverser.
  let faces = indices;
  if (hiddenBy) {
    const hidden = Array.from(
      { length: count },
      (_, v) => evalField(hiddenBy, positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]) < -0.003,
    );
    faces = [];
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
      if (!(hidden[a] && hidden[b] && hidden[c])) faces.push(a, b, c);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
  geometry.setIndex(faces);
  return geometry;
}

export function buildBody(envMap: Texture | null = null): Body {
  const bones = new Map<string, Bone>();
  for (const spec of BONES) {
    const bone = new Bone();
    bone.name = spec.name;
    bone.position.set(...spec.pos);
    if (spec.bind) bone.rotation.set(...spec.bind);
    bones.set(spec.name, bone);
    if (spec.parent) bones.get(spec.parent)!.add(bone);
  }
  const order = BONES.map((b) => b.name);
  const hips = bones.get("hips")!;
  hips.updateMatrixWorld(true);

  const fur: Field = { compiled: compile(FUR, bones, order) };
  const shirt: Field = { compiled: compile(SHIRT, bones, order), hem: HEM_Y };
  const at = (name: string) => new Vector3().setFromMatrixPosition(bones.get(name)!.matrixWorld);
  const print = { front: shirtFrontTexture(), back: shirtBackTexture() };

  const skeleton = new Skeleton(order.map((name) => bones.get(name)!));
  const object = new Group();
  object.add(hips);
  const parts = [
    { geometry: buildGeometry(fur, order.length, shirt), material: furMaterial(at("head"), envMap) },
    { geometry: buildGeometry(shirt, order.length), material: shirtMaterial(at("chest"), print, envMap) },
  ];
  for (const { geometry, material } of parts) {
    const mesh = new SkinnedMesh(geometry, material);
    mesh.frustumCulled = false;
    object.add(mesh);
    mesh.bind(skeleton);
  }

  return {
    object,
    dispose: () => {
      for (const { geometry, material } of parts) {
        geometry.dispose();
        material.dispose();
      }
      print.front.dispose();
      print.back.dispose();
      skeleton.dispose();
    },
  };
}

// --- Matériaux -----------------------------------------------------------------

type Paint = {
  uniforms: Record<string, { value: unknown }>;
  // GLSL : déclarations, peinture de diffuseColor, puis rugosité et émission.
  declare: string;
  color: string;
  roughness?: string;
  emissive?: string;
};

// Branche de la peinture procédurale dans l'espace de la pose de référence.
function paint(material: MeshPhysicalMaterial, { uniforms, declare, color, roughness = "", emissive = "" }: Paint) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uRim: heroRim });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;\nvarying vec3 vRestN;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;\nvRestN = normal;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vRest;\nvarying vec3 vRestN;\nuniform vec3 uRim;\n${declare}`,
      )
      .replace("#include <color_fragment>", `#include <color_fragment>\n${color}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${roughness}`)
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
${emissive}
// Contre-jour : liseré coloré sur les bords de la silhouette.
float rimF = pow(clamp(1.0 - abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 4.0);
totalEmissiveRadiance += uRim * rimF;`,
      );
  };
  // Deux peintures différentes ne doivent pas partager le même programme.
  material.customProgramCacheKey = () => color;
  return material;
}

// Pelage façon peluche et visage kawaii.
function furMaterial(head: Vector3, envMap: Texture | null) {
  return paint(
    new MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.85,
      sheen: 0.4,
      sheenRoughness: 0.5,
      sheenColor: new Color("#59607a"),
      envMap,
      envMapIntensity: 0.22,
    }),
    {
      uniforms: { uHead: { value: head } },
      declare: `uniform vec3 uHead;

// Masque d'ellipse au bord antialiasé, quelle que soit la distance.
float blob(vec2 p, float angle, vec2 radii) {
  p = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * p;
  float d = (length(p / radii) - 1.0) * min(radii.x, radii.y);
  float w = max(fwidth(d), 0.0008);
  return 1.0 - smoothstep(-w, w, d);
}
// Arc de cercle inférieur (sourire).
float smile(vec2 p, float r) {
  float d = abs(length(p) - r) - 0.0035;
  float w = max(fwidth(d), 0.0008);
  return (1.0 - smoothstep(-w, w, d)) * step(p.y, 0.0);
}`,
      color: `float eye = 0.0;
float shine = 0.0;
vec2 face = vRest.xy - uHead.xy;
// Symétrie gauche / droite : une seule moitié à décrire.
vec2 half_ = vec2(abs(face.x), face.y);
float patch_ = blob(half_ - vec2(0.118, 0.232), 0.45, vec2(0.066, 0.084));
float eye_ = blob(half_ - vec2(0.108, 0.24), 0.0, vec2(0.043, 0.048));
float blush = 1.0 - smoothstep(0.3, 1.0, length((half_ - vec2(0.2, 0.15)) / vec2(0.05, 0.034)));
float mouth = max(smile(half_ - vec2(0.021, 0.138), 0.021), 0.0);
// Les reflets sont du même côté sur les deux yeux.
vec2 eyeP = vec2(face.x - sign(face.x) * 0.108, face.y - 0.24);
float shine_ = max(blob(eyeP - vec2(0.013, 0.017), 0.0, vec2(0.0145)), blob(eyeP + vec2(0.014, 0.017), 0.0, vec2(0.0065)));
if (vRest.z > uHead.z + 0.05 && vRestN.z > 0.0) {
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.32, 0.36), blush * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03), mouth);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.033, 0.04), patch_);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004), eye_);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), shine_);
  eye = eye_;
  shine = shine_;
}`,
      roughness: "roughnessFactor = mix(roughnessFactor, 0.12, eye);",
      emissive: "totalEmissiveRadiance += vec3(0.55) * shine;",
    },
  );
}

// T-shirt en coton : couleur unie, impressions devant et dans le dos.
function shirtMaterial(chest: Vector3, print: { front: Texture; back: Texture }, envMap: Texture | null) {
  return paint(
    new MeshPhysicalMaterial({
      color: SHIRT_COLOR,
      roughness: 0.9,
      sheen: 0.3,
      sheenRoughness: 0.6,
      sheenColor: new Color("#a78bfa"),
      envMap,
      envMapIntensity: 0.25,
    }),
    {
      uniforms: {
        uChest: { value: chest },
        uFront: { value: print.front },
        uBack: { value: print.back },
        uHem: { value: HEM_Y },
      },
      declare: "uniform vec3 uChest;\nuniform sampler2D uFront;\nuniform sampler2D uBack;\nuniform float uHem;",
      color: `// Couture de l'ourlet.
float stitch = 1.0 - smoothstep(0.0012, 0.003, abs(vRest.y - uHem - 0.024));
diffuseColor.rgb *= 1.0 - 0.3 * stitch;
// Impressions carrées projetées à plat ; le dos est retourné pour être lisible.
vec2 uvP = (vRest.xy - vec2(uChest.x, uChest.y - 0.085)) / 0.4;
bool isFront = vRestN.z > 0.0;
if (!isFront) uvP.x = -uvP.x;
uvP += 0.5;
// Échantillonnage hors des branches : les dérivées restent valides.
vec4 inkFront = texture2D(uFront, uvP);
vec4 inkBack = texture2D(uBack, uvP);
if (all(greaterThan(uvP, vec2(0.0))) && all(lessThan(uvP, vec2(1.0)))) {
  vec4 ink = isFront ? inkFront : inkBack;
  diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb, ink.a);
}`,
    },
  );
}
