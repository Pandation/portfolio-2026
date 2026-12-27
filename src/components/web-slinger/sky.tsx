"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BackSide, Color, DoubleSide, type Mesh, ShaderMaterial, Vector3 } from "three";
import { timeUniform } from "./time";

// ---------------------------------------------------------------------------
// Ciel de coucher de soleil façon comics : dégradé en aplats (zénith violet →
// magenta → orange), soleil géant dans l'axe de l'avenue et nuages découpés
// en trois tons. Le brouillard, plus rose que l'horizon, transforme la
// skyline en silhouettes.
// ---------------------------------------------------------------------------

export const HAZE = new Color("#c4517f");
// Dans l'axe de l'avenue (-Z), à peine décalé pour éclairer un seul trottoir.
export const SUN_DIR = new Vector3(0.05, 0.17, -1).normalize();

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
varying vec3 vDir;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}

vec3 ramp(float h) {
  vec3 c = mix(vec3(1.0, 0.36, 0.07), vec3(1.0, 0.17, 0.13), smoothstep(0.0, 0.16, h));
  c = mix(c, vec3(0.72, 0.07, 0.26), smoothstep(0.14, 0.32, h));
  c = mix(c, vec3(0.2, 0.04, 0.33), smoothstep(0.3, 0.58, h));
  return mix(c, vec3(0.05, 0.03, 0.2), smoothstep(0.55, 0.95, h));
}

void main() {
  vec3 dir = normalize(vDir);
  float h = max(dir.y, 0.0);

  // Aplats : le dégradé est en partie quantifié, comme des encres superposées.
  float wobble = (noise(dir.xz * 5.0) - 0.5) * 0.03;
  float steps = 14.0;
  float q = (floor((h + wobble) * steps) + 0.5) / steps;
  vec3 col = mix(ramp(h), ramp(max(q, 0.0)), 0.6);

  // Soleil : disque net, deux auréoles en aplat et rayons larges.
  float a = acos(clamp(dot(dir, uSunDir), -1.0, 1.0));
  vec2 sp = vec2(dir.x - uSunDir.x, dir.y - uSunDir.y);
  float ray = step(0.5, fract(atan(sp.y, sp.x) / 6.28318 * 18.0 + uTime * 0.006));
  col += vec3(0.45, 0.1, 0.02) * ray * exp(-a * 3.2) * 0.35;
  col = mix(col, vec3(1.0, 0.26, 0.1), (1.0 - smoothstep(0.235, 0.239, a)) * 0.5);
  col = mix(col, vec3(1.0, 0.38, 0.08), (1.0 - smoothstep(0.17, 0.174, a)) * 0.7);

  // Nuages étirés à l'horizontale : bord net, ventre doré, sommet violet.
  float az = atan(dir.x, -dir.z);
  vec2 uv = vec2(az * 3.2 + uTime * 0.004, h * 13.0);
  float c = fbm(uv);
  float below = fbm(uv - vec2(0.0, 0.35));
  float cover = smoothstep(0.53, 0.545, c) * smoothstep(0.03, 0.1, h) * (1.0 - smoothstep(0.55, 0.8, h));
  vec3 cloud = mix(vec3(0.45, 0.06, 0.33), vec3(0.95, 0.2, 0.25), step(0.6, c));
  cloud = mix(cloud, vec3(1.0, 0.6, 0.25), step(below, 0.5));
  vec3 sun = vec3(1.3, 0.85, 0.22);
  col = mix(col, sun, 1.0 - smoothstep(0.115, 0.118, a));
  col = mix(col, cloud, cover * 0.85);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function Sky() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uTime: timeUniform,
          uSunDir: { value: SUN_DIR },
        },
        side: BackSide,
        depthWrite: false,
        fog: false,
      }),
    [],
  );

  const ref = useRef<Mesh>(null);

  useFrame(({ camera }) => {
    // La sphère suit la caméra : le ciel reste à l'infini.
    ref.current?.position.copy(camera.position);
  });

  return (
    <mesh ref={ref} renderOrder={-1} frustumCulled={false} material={material}>
      <sphereGeometry args={[500, 32, 16]} />
    </mesh>
  );
}

// Faisceau lumineux additif : cône ouvert, intense à la source (uv.y = 0),
// qui s'estompe au loin et sur les bords (selon l'angle de vue).
export function beamMaterial(color: Color, strength: number) {
  return new ShaderMaterial({
    uniforms: { uColor: { value: color }, uStrength: { value: strength } },
    vertexShader: /* glsl */ `
      varying float vV;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vV = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uStrength;
      varying float vV;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        float edge = pow(clamp(abs(dot(normalize(vN), normalize(vView))), 0.0, 1.0), 1.6);
        float a = edge * pow(clamp(1.0 - vV, 0.0, 1.0), 1.8) * uStrength;
        gl_FragColor = vec4(uColor * a, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    fog: false,
  });
}
