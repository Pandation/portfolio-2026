import {
  Bone,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  MeshPhysicalMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  SRGBColorSpace,
  type Texture,
  Uint16BufferAttribute,
  Vector3,
} from "three";

// ---------------------------------------------------------------------------
// Corps de Pandaman, modélisé d'après l'image de référence
// assets-src/web-slinger/concept-front-light.png : proportions, équipement et
// costume en viennent directement (voir assets-src/web-slinger/body/build.mjs).
// - BODY_URL : maillage de la moitié gauche, complété ici en miroir.
// - COSTUME_URL : l'image vue de face (moitié gauche) et le dos (moitié droite),
//   projetés sur le corps comme deux diapositives.
// ---------------------------------------------------------------------------

export const BODY_URL = "/models/pandaman.bin";
export const COSTUME_URL = "/models/pandaman.webp";

// Hauteur du bassin quand le héros est debout, jambes tendues.
export const HIP_HEIGHT = 0.983;

// Hauteur de la cheville au-dessus du sol : épaisseur de semelle comprise.
const SOLE = 0.102;

// Liseré de contre-jour, teinté par le panneau actif (piloté par le Director).
export const heroRim = { value: new Color(0, 0, 0) };

type V3 = [number, number, number];

type BodyFile = {
  vertices: number;
  triangles: number;
  scale: number;
  uvScale: number;
  bones: string[];
  joints: Record<string, V3>;
};

function parseBody(buffer: ArrayBuffer) {
  const size = new Uint32Array(buffer, 0, 1)[0];
  const info: BodyFile = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const n = info.vertices;
  let offset = 4 + size;
  const take = <T extends { byteLength: number }>(
    Type: new (buffer: ArrayBuffer, offset: number, length: number) => T,
    length: number,
  ) => {
    const view = new Type(buffer, offset, length);
    offset += view.byteLength;
    return view;
  };
  return {
    info,
    position: take(Int16Array, n * 3),
    uv: take(Int16Array, n * 2),
    suit: take(Int8Array, n * 2),
    skinIndex: take(Uint8Array, n * 4),
    skinWeight: take(Uint8Array, n * 4),
    index: take(Uint16Array, info.triangles * 3),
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
      [`foot${s}`, `ankle${s}`, [s === "L" ? 0.04 : -0.04, -SOLE, 0.105]],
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

// Demi-largeur et hauteur, en pixels, de l'image projetée sur le corps.
const HALF_WIDTH = 280;
const IMAGE_HEIGHT = 1024;

// Moitié gauche du fichier, puis son miroir. aSuit : coordonnées dans l'image
// (écart à l'axe, hauteur), orientation vers l'avant, fourrure des oreilles.
function toGeometry({ info, ...half }: ReturnType<typeof parseBody>) {
  const n = info.vertices;
  const left = new BufferGeometry();
  left.setAttribute("position", new Float32BufferAttribute(Float32Array.from(half.position, (x) => x * info.scale), 3));
  left.setIndex(Array.from(half.index));
  left.computeVertexNormals();

  const position = new Float32Array(n * 6);
  const normal = new Float32Array(n * 6);
  const suit = new Float32Array(n * 8);
  const skinIndex = new Uint16Array(n * 8);
  const skinWeight = new Float32Array(n * 8);
  const opposite = info.bones.map((name) => {
    const other = name.replace(/[LR]$/, (s) => (s === "L" ? "R" : "L"));
    return info.bones.indexOf(other);
  });
  const p = new Vector3();
  const m = new Vector3();
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(left.getAttribute("position"), i);
    m.fromBufferAttribute(left.getAttribute("normal"), i);
    // Sur l'axe, les deux moitiés partagent la même normale : aucune couture.
    if (p.x === 0) m.setX(0).normalize();
    const [dx, y] = [half.uv[i * 2] * info.uvScale, half.uv[i * 2 + 1] * info.uvScale];
    for (const [side, sign] of [[0, 1], [n, -1]]) {
      const v = side + i;
      position.set([p.x * sign, p.y, p.z], v * 3);
      normal.set([m.x * sign, m.y, m.z], v * 3);
      suit.set([(dx * sign) / (HALF_WIDTH * 2) + 0.5, 1 - y / IMAGE_HEIGHT, half.suit[i * 2] / 127, half.suit[i * 2 + 1]], v * 4);
      for (let k = 0; k < 4; k++) {
        const bone = half.skinIndex[i * 4 + k];
        skinIndex[v * 4 + k] = sign > 0 ? bone : opposite[bone];
        skinWeight[v * 4 + k] = half.skinWeight[i * 4 + k] / 255;
      }
    }
  }
  left.dispose();
  const index: number[] = Array.from(half.index);
  for (let t = 0; t < half.index.length; t += 3) {
    index.push(half.index[t] + n, half.index[t + 2] + n, half.index[t + 1] + n);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("aSuit", new Float32BufferAttribute(suit, 4));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
  geometry.setIndex(index);
  return geometry;
}

export type Body = {
  object: Group;
  dispose: () => void;
};

export function buildBody(file: ArrayBuffer, costume: Texture, envMap: Texture | null = null): Body {
  const body = parseBody(file);
  const bones = buildSkeleton(body.info);
  const geometry = toGeometry(body);
  const material = suitMaterial(costume, envMap);
  const skeleton = new Skeleton(body.info.bones.map((name) => bones.get(name)!));
  const object = new Group();
  object.add(bones.get("hips")!);
  const mesh = new SkinnedMesh(geometry, material);
  mesh.frustumCulled = false;
  object.add(mesh);
  mesh.bind(skeleton);

  return {
    object,
    dispose: () => {
      geometry.dispose();
      material.dispose();
      skeleton.dispose();
    },
  };
}

// --- Costume -------------------------------------------------------------------

// Image de référence projetée sur le corps, puis ombrage en aplats façon
// animation (« cel shading »), avec contre-jour coloré.
function suitMaterial(costume: Texture, envMap: Texture | null) {
  const material = new MeshPhysicalMaterial({
    roughness: 0.62,
    specularIntensity: 0.45,
    sheen: 0.12,
    sheenRoughness: 0.45,
    sheenColor: new Color("#6a5cff"),
    envMap,
    envMapIntensity: 0.3,
  });
  const uniforms = { uRim: heroRim, uCostume: { value: costume } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 aSuit;\nvarying vec4 vSuit;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSuit = aSuit;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec3 uRim;
uniform sampler2D uCostume;
varying vec4 vSuit;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
// Face à gauche de la texture, dos à droite (vu de dos, donc inversé).
float back = step(vSuit.z, 0.0);
vec2 slide = vec2(mix(vSuit.x, 2.0 - vSuit.x, back) * 0.5, vSuit.y);
// Dérivées de la coordonnée continue : pas de couture entre face et dos.
vec2 sx = dFdx(vSuit.xy) * vec2(0.5, 1.0);
vec2 sy = dFdy(vSuit.xy) * vec2(0.5, 1.0);
float tone = textureGrad(uCostume, slide, sx, sy).r;
// Sur les flancs, l'image s'étirerait : aplat noir ou blanc le plus proche.
float around = textureLod(uCostume, slide, 5.0).r;
float plain = mix(0.0135, 0.76, smoothstep(0.2, 0.3, around));
tone = mix(plain, tone, smoothstep(0.14, 0.36, abs(vSuit.z)));
float fur = step(0.5, vSuit.w);
tone = mix(tone, 0.012, fur);
float white = smoothstep(0.12, 0.45, tone);
diffuseColor.rgb = tone * mix(vec3(1.6, 1.57, 1.8), vec3(1.2, 1.18, 1.22), white);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
// Contre-jour franc, plus large sur les noirs : il dessine la silhouette.
float facing = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
float rimEdge = mix(0.3, 0.22, white);
float rimF = 1.0 - smoothstep(rimEdge - 0.04, rimEdge, facing);
// Pas de liseré sur les crampons des semelles : il s'y effilocherait.
rimF *= smoothstep(0.02, 0.13, vSuit.y);
// Reflet discret sur les noirs, modulé par le tissu : il révèle le relief.
float shine = smoothstep(0.45, 0.95, dot(normal, normalize(vec3(-0.45, 0.65, 0.62))));
totalEmissiveRadiance += vec3(0.62, 0.6, 0.85) * shine * (1.0 - white) * tone;
totalEmissiveRadiance += (uRim * 0.7 + vec3(0.09, 0.04, 0.16)) * rimF;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `// Aplats : la lumière est ramenée à quelques paliers aux bords nets, sans
// toucher aux détails du costume.
float lum = max(dot(outgoingLight, vec3(0.3, 0.55, 0.15)) / max(tone, 0.012), 1e-4);
float level = sqrt(lum) * 3.0;
float flat_ = (floor(level) + smoothstep(0.3, 0.7, fract(level))) / 3.0;
outgoingLight *= mix(1.0, flat_ * flat_ / lum, 0.45);
#include <opaque_fragment>`,
      );
  };
  return material;
}

export function prepareCostume(texture: Texture) {
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
