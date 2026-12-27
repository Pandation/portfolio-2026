import { BoxGeometry, type BufferGeometry, Float32BufferAttribute, MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Block, type CityLayout, LEDGE_HEIGHT, LEDGE_WIDTH, STREET_HALF } from "./layout";
import { HAZE, SUN_DIR } from "./sky";
import { pixelAngle, timeUniform } from "./time";

// ---------------------------------------------------------------------------
// Façades procédurales : un seul matériau pour toute la ville. Chaque boîte
// porte un « style » (attribut aStyle) et le shader dessine étages, fenêtres,
// intérieurs allumés, reflets du ciel sur le verre et toits en gravier.
// Les UV sont en mètres le long de chaque façade ; la hauteur vient de la
// position monde, si bien que les étages s'alignent d'un volume à l'autre.
// ---------------------------------------------------------------------------

// Styles : 0 = fenêtres percées (brique, pierre), 1 = mur-rideau vitré,
// 2 = bandeaux de fenêtres filants.
type Style = { seed: number; kind: 0 | 1 | 2; lit: number; tint: number };

const PARAPET = 0.9;

function box(
  w: number,
  h: number,
  d: number,
  cx: number,
  cy: number,
  cz: number,
  style: Style,
  top: number,
): BufferGeometry {
  const geo = new BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  // Ordre des faces de BoxGeometry : +x, -x, +y, -y, +z, -z (4 sommets chacune).
  for (let face = 0; face < 6; face++) {
    const span = face < 2 ? d : w;
    for (let v = 0; v < 4; v++) {
      const i = face * 4 + v;
      // Décalage par face : les coins ne tombent pas tous sur la même colonne.
      uv.setXY(i, uv.getX(i) * span + face * 3.7, uv.getY(i));
    }
  }
  const count = geo.attributes.position.count;
  const styles = new Float32Array(count * 4);
  const tops = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    styles.set([style.seed, style.kind, style.lit, style.tint], i * 4);
    tops[i] = top;
  }
  geo.setAttribute("aStyle", new Float32BufferAttribute(styles, 4));
  geo.setAttribute("aTop", new Float32BufferAttribute(tops, 1));
  geo.translate(cx, cy, cz);
  return geo;
}

function styleFor(block: Block, i: number, rand: () => number): Style {
  const seed = (i * 0.6180339) % 1;
  if (block.role === "skyline" || block.role === "tower") {
    const glass = block.height > 110 ? rand() < 0.7 : rand() < 0.35;
    return { seed, kind: glass ? 1 : rand() < 0.5 ? 2 : 0, lit: 0.12 + rand() * 0.16, tint: Math.floor(rand() * 4) };
  }
  // Rangée sur l'avenue : immeubles anciens, plus chaleureux, quelques bureaux.
  const office = block.height > 60 && rand() < 0.5;
  return { seed, kind: office ? 2 : 0, lit: 0.14 + rand() * 0.18, tint: Math.floor(rand() * 4) };
}

export function buildCityGeometry(layout: CityLayout) {
  let s = 99;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const parts: BufferGeometry[] = [];

  layout.blocks.forEach((b, i) => {
    const style = styleFor(b, i, rand);
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    parts.push(box(w, b.height, d, cx, b.height / 2, cz, style, b.height));

    const street = b.role !== "skyline";
    if (street) {
      // Muret côté avenue (le héros s'y perche) et parapet sur les trois autres côtés.
      const inner = Math.abs(b.x0) === STREET_HALF ? b.x0 : b.x1;
      const outer = inner === b.x0 ? b.x1 : b.x0;
      const dir = Math.sign(cx);
      const top = b.height + LEDGE_HEIGHT;
      const y = b.height + LEDGE_HEIGHT / 2;
      parts.push(box(LEDGE_WIDTH, LEDGE_HEIGHT, d, inner + dir * (LEDGE_WIDTH / 2), y, cz, style, top));
      parts.push(box(0.4, PARAPET, d, outer - dir * 0.2, b.height + PARAPET / 2, cz, style, top));
      for (const z of [b.z0 + 0.2, b.z1 - 0.2]) {
        parts.push(box(w - 0.9, PARAPET, 0.4, cx, b.height + PARAPET / 2, z, style, top));
      }
    }

    // Retraits successifs au sommet des tours : la skyline n'est plus faite de boîtes.
    if (b.role === "skyline" && b.height > 90) {
      let tw = w;
      let td = d;
      let base = b.height;
      const tiers = b.height > 160 ? 2 : 1;
      for (let t = 0; t < tiers; t++) {
        tw *= 0.62 + rand() * 0.15;
        td *= 0.62 + rand() * 0.15;
        const th = b.height * (0.12 + rand() * 0.1);
        parts.push(box(tw, th, td, cx, base + th / 2, cz, style, base + th));
        base += th;
      }
    }
    if (b.role === "tower") {
      const th = 10 + rand() * 8;
      parts.push(box(w * 0.7, th, d * 0.7, cx + Math.sign(cx) * w * 0.12, b.height + th / 2, cz, style, b.height + th));
    }
  });

  const merged = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

export function facadeMaterial() {
  const material = new MeshStandardMaterial({ roughness: 0.88, metalness: 0, emissive: "#ffffff" });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: timeUniform, uPixelAngle: pixelAngle, uSunDir: { value: SUN_DIR } });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec4 aStyle;
attribute float aTop;
flat varying vec4 vStyle;
flat varying float vTop;
varying vec3 vPos;
varying vec3 vObjN;
varying vec2 vFace;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vStyle = aStyle;
vTop = aTop;
vPos = (modelMatrix * vec4(position, 1.0)).xyz;
vObjN = normal;
vFace = uv;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uTime;
uniform float uPixelAngle;
uniform vec3 uSunDir;
flat varying vec4 vStyle;
flat varying float vTop;
varying vec3 vPos;
varying vec3 vObjN;
varying vec2 vFace;

float hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

// Rectangle anticrénelé : fw = largeur d'un pixel dans les mêmes unités.
float rectMask(vec2 f, vec2 lo, vec2 hi, vec2 fw) {
  vec2 a = smoothstep(lo - fw, lo + fw, f);
  vec2 b = 1.0 - smoothstep(hi - fw, hi + fw, f);
  return a.x * a.y * b.x * b.y;
}

vec3 wallTint(float t) {
  if (t < 0.5) return vec3(0.13, 0.085, 0.24);   // violet
  if (t < 1.5) return vec3(0.3, 0.06, 0.12);     // brique framboise
  if (t < 2.5) return vec3(0.32, 0.14, 0.12);    // pierre rosée
  return vec3(0.05, 0.1, 0.24);                  // bleu ardoise
}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float seed = vStyle.x;
float kind = vStyle.y;
float litRatio = vStyle.z;
vec3 wall = wallTint(vStyle.w);
bool roof = vObjN.y > 0.5;
bool under = vObjN.y < -0.5;

// Trame selon le style.
vec2 cellSize = kind < 0.5 ? vec2(2.4, 3.4) : kind < 1.5 ? vec2(1.6, 3.8) : vec2(3.2, 3.6);
vec2 lo = kind < 0.5 ? vec2(0.22, 0.24) : kind < 1.5 ? vec2(0.035, 0.1) : vec2(0.0, 0.3);
vec2 hi = kind < 0.5 ? vec2(0.78, 0.84) : kind < 1.5 ? vec2(0.965, 0.95) : vec2(1.0, 0.82);
if (kind > 1.5) wall *= 0.75;
if (kind > 0.5 && kind < 1.5) wall = vec3(0.07, 0.06, 0.19);

vec2 coord = vec2(vFace.x + seed * 37.0, vPos.y) / cellSize;
vec2 cell = floor(coord);
vec2 f = fract(coord);
// Taille d'un pixel sur la façade, estimée par la distance et l'angle de vue
// (plus stable que fwidth, qui scintille sur certains GPU).
vec3 toCam = cameraPosition - vPos;
float dist = length(toCam);
float graze = max(abs(dot(normalize(vObjN), toCam / max(dist, 1e-3))), 0.15);
vec2 fw = dist * uPixelAngle / cellSize * vec2(1.0 / graze, 1.0 / mix(1.0, graze, 0.5));
// Loin de la caméra, la trame se fond en une teinte moyenne (pas de moiré).
float detail = 1.0 - smoothstep(0.18, 0.55, max(fw.x, fw.y));

float glassArea = (hi.x - lo.x) * (hi.y - lo.y);
float win = rectMask(f, lo, hi, fw * 1.2);
// Meneaux du mur-rideau et des bandeaux.
if (kind > 0.5) {
  float mull = kind < 1.5 ? 0.5 : 0.25;
  vec2 mf = fract(coord * vec2(1.0 / mull, 1.0));
  win *= smoothstep(0.0, fw.x * 2.0 / mull + 0.02, mf.x) * smoothstep(0.0, fw.x * 2.0 / mull + 0.02, 1.0 - mf.x);
}
// Rez-de-chaussée et dernier niveau : pas de fenêtres de bureau.
float aboveGround = step(4.5, vPos.y);
float belowTop = step(vPos.y, vTop - 1.6);
win *= aboveGround * belowTop;

// --- État de chaque pièce -----------------------------------------------
float h1 = hash3(vec3(cell, seed * 91.0));
float h2 = hash3(vec3(cell.yx, seed * 17.0 + 3.0));
float floorLit = step(hash3(vec3(0.0, cell.y, seed * 53.0)), 0.1);
float ratio = mix(litRatio, 0.85, floorLit * step(0.5, kind));
// Une pièce sur dix change d'état de temps en temps.
float epoch = step(h2, 0.1) * floor(uTime / 23.0 + h2 * 50.0);
float on = step(hash3(vec3(cell, seed * 91.0 + epoch * 7.3)), ratio);

vec3 warm = vec3(1.0, 0.56, 0.24);
vec3 neutral = vec3(1.0, 0.78, 0.52);
vec3 cool = vec3(0.62, 0.78, 1.0);
vec3 roomCol = h2 < 0.45 ? warm : h2 < 0.78 ? neutral : cool;
if (kind > 0.5 && kind < 1.5) roomCol = mix(roomCol, cool, 0.5);
float roomI = 0.35 + h1 * 0.75;
// Plafonnier : plus clair en haut de la fenêtre ; stores baissés au hasard.
float fy = clamp((f.y - lo.y) / max(hi.y - lo.y, 1e-3), 0.0, 1.0);
float fx = clamp((f.x - lo.x) / max(hi.x - lo.x, 1e-3), 0.0, 1.0);
float interior = mix(0.55, 1.0, fy) * (0.8 + 0.2 * sin(fx * 3.14159));
float blind = 1.0 - h1 * 0.9;
interior *= mix(1.0, 0.3, smoothstep(blind - 0.04, blind, fy) * step(0.6, h2));
// Téléviseurs : lueur bleue qui scintille.
float tv = step(0.94, h1) * step(h2, 0.5);
roomCol = mix(roomCol, vec3(0.45, 0.6, 1.0), tv);
roomI *= mix(1.0, 0.55 + 0.45 * sin(uTime * 9.0 + h2 * 40.0) * sin(uTime * 3.1 + h1 * 9.0), tv);

vec3 glow = roomCol * roomI * interior * on * win;
// Lumière moyenne vue de loin.
vec3 farGlow = mix(warm, neutral, 0.5) * 0.55 * ratio * glassArea * aboveGround;
glow = mix(farGlow, glow, detail);

// --- Mur : bandeaux d'étage, encadrements, salissures --------------------
vec3 base = wall * (0.9 + 0.14 * hash3(vec3(floor(vFace.x * 0.25), floor(vPos.y * 0.3), seed)));
float band = 1.0 - smoothstep(0.0, fw.y * 1.5 + 0.015, abs(f.y - 0.04));
base = mix(base, wall * 1.6, band * 0.6 * detail * step(kind, 1.5));
float sill = rectMask(f, vec2(lo.x - 0.03, lo.y - 0.045), vec2(hi.x + 0.03, lo.y), fw);
base = mix(base, wall * 1.9, sill * step(kind, 0.5) * detail * aboveGround);
// Corniche sous le toit.
float cornice = smoothstep(vTop - 1.6, vTop - 1.3, vPos.y) * (1.0 - smoothstep(vTop - 0.6, vTop - 0.5, vPos.y));
base = mix(base, wall * 1.8, cornice * step(kind, 0.5));
// Pied d'immeuble plus sombre (occlusion de la rue).
base *= mix(0.55, 1.0, smoothstep(0.0, 14.0, vPos.y));

vec3 glass = vec3(0.035, 0.02, 0.08);
float winMix = mix(glassArea * aboveGround, win, detail);
diffuseColor.rgb = mix(base, glass, winMix);

if (roof) {
  float g = hash3(floor(vPos * 1.7)) * 0.35 + hash3(floor(vPos * 0.23)) * 0.4;
  diffuseColor.rgb = vec3(0.13, 0.07, 0.17) * (0.7 + g);
  glow = vec3(0.0);
  winMix = 0.0;
}
if (under) glow = vec3(0.0);

// Soleil rasant en aplat : seuls les étages au-dessus de l'ombre portée par
// l'autre trottoir le reçoivent, avec une limite franche façon comics.
vec3 n = normalize(vObjN);
// Licence graphique : le trottoir opposé est aussi éclairé, en rose.
float lead = step(0.02, dot(n, uSunDir));
float shadowLine = mix(25.0, 24.0, lead) + 10.0 * hash3(vec3(seed * 77.0, 1.0, 2.0)) + vFace.x * 0.35;
float sunlit = max(lead, step(0.5, abs(n.x))) * smoothstep(-0.4, 0.4, vPos.y - shadowLine);
vec3 sunGlow = (diffuseColor.rgb + vec3(0.05, 0.02, 0.02)) * mix(vec3(3.0, 0.75, 0.75), vec3(3.4, 1.35, 0.5), lead) * sunlit;
if (roof) sunGlow = vec3(0.12, 0.035, 0.03);

// Reflet du couchant sur les vitres éteintes (fresnel), porté en émissif.
vec3 viewDir = normalize(vPos - cameraPosition);
vec3 r = reflect(viewDir, n);
float fres = pow(clamp(1.0 - dot(-viewDir, n), 0.0, 1.0), 3.0);
float toSun = smoothstep(-0.4, 1.0, dot(r, uSunDir));
vec3 skyRefl = mix(vec3(0.85, 0.2, 0.22), vec3(0.16, 0.06, 0.4), smoothstep(0.0, 0.45, r.y));
skyRefl = mix(skyRefl * 0.55, vec3(1.2, 0.55, 0.18), toSun * toSun);
vec3 reflection = skyRefl * (0.3 + fres * 0.8) * winMix * (1.0 - on * detail) * (roof ? 0.0 : 1.0);

// Lueur des écrans de la rue sur les premiers étages.
vec3 streetBounce = vec3(0.6, 0.12, 0.42) * exp(-vPos.y / 12.0) * 0.2 * (roof ? 0.0 : 1.0);
vec3 facadeEmissive = glow * 0.9 + reflection + streetBounce + sunGlow;`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.2, winMix);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
totalEmissiveRadiance = facadeEmissive;`,
      );
  };
  return material;
}

// Asphalte humide : flaques qui reflètent le couchant, passages piétons, halos des
// lampadaires calculés directement dans le shader (étirés dans les flaques,
// comme un reflet vers la caméra).
export function asphaltMaterial(zStart: number, lampSpacing: number, lampX: number) {
  const material = new MeshStandardMaterial({ color: "#2a1c3a", roughness: 0.7, metalness: 0.1, emissive: "#ffffff" });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uHaze: { value: HAZE },
      uLamps: { value: [zStart, lampSpacing, lampX] },
    });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPos = (modelMatrix * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vPos;
uniform vec3 uHaze;
uniform vec3 uLamps;

float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
float n = noise2(vPos.xz * 0.11) * 0.6 + noise2(vPos.xz * 0.37) * 0.3 + noise2(vPos.xz * 1.9) * 0.1;
float puddle = smoothstep(0.5, 0.58, n);
diffuseColor.rgb *= mix(1.0 + (noise2(vPos.xz * 3.0) - 0.5) * 0.4, 0.45, puddle);

// Passages piétons : bandes blanches en travers de l'avenue.
float crossing = step(mod(vPos.z + 9.0, 46.0), 4.5) * step(abs(vPos.x), 8.6) * step(0.5, fract(vPos.x / 1.5));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.62, 0.7), crossing * 0.9);

// Halos des lampadaires (alternés d'un trottoir à l'autre).
vec3 toCam = normalize(cameraPosition - vPos);
vec2 stretch = normalize(toCam.xz + 1e-4);
vec3 pools = vec3(0.0);
float k0 = floor((uLamps.x - vPos.z) / uLamps.y + 0.5);
for (int j = -1; j <= 1; j++) {
  float k = k0 + float(j);
  float side = mod(k, 2.0) < 0.5 ? -1.0 : 1.0;
  vec2 lamp = vec2(side * uLamps.z, uLamps.x - k * uLamps.y);
  vec2 d = vPos.xz - lamp;
  pools += vec3(1.0, 0.6, 0.3) * exp(-dot(d, d) / 30.0) * 0.32;
  // Reflet : tache allongée vers la caméra dans les flaques.
  float along = dot(d, stretch);
  float across = dot(d, vec2(-stretch.y, stretch.x));
  pools += vec3(1.0, 0.65, 0.35) * exp(-across * across / 0.5 - along * along / 60.0) * puddle * 0.6;
}
float fres = pow(clamp(1.0 - toCam.y, 0.0, 1.0), 4.0);
vec3 asphaltEmissive = pools + uHaze * puddle * (0.12 + fres * 0.9);`,
      )
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.45, puddle);",
      )
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance = asphaltEmissive;");
  };
  return material;
}
