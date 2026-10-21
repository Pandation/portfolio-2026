"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BackSide,
  Color,
  CylinderGeometry,
  DoubleSide,
  type Mesh,
  ShaderMaterial,
  Vector3,
} from "three";
import { timeUniform } from "./time";

// ---------------------------------------------------------------------------
// Ciel de nuit en shader : dégradé zénith → halo orangé de la ville à
// l'horizon, nuages éclairés par en dessous, étoiles et lune. Le brouillard
// de la scène reprend la couleur de l'horizon pour fondre la skyline dedans.
// ---------------------------------------------------------------------------

export const HORIZON = new Color("#2a1d3a");

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform vec3 uHorizon;
uniform vec3 uMoonDir;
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
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;

  // Dégradé : zénith bleu nuit, halo violet puis orange sodium au ras de l'horizon.
  vec3 zenith = vec3(0.012, 0.016, 0.045);
  vec3 mid = vec3(0.05, 0.045, 0.12);
  vec3 glow = vec3(0.42, 0.2, 0.16);
  vec3 col = mix(uHorizon, mid, smoothstep(0.0, 0.18, h));
  col = mix(col, zenith, smoothstep(0.15, 0.7, h));
  col += glow * exp(-max(h, 0.0) * 14.0) * 0.55;

  // Nuages : couche plane projetée, éclairée par la ville (dessous orangé).
  if (h > 0.0) {
    vec2 uv = dir.xz / (h + 0.08) * 1.4 + vec2(uTime * 0.004, uTime * 0.0015);
    float c = fbm(uv);
    float cover = smoothstep(0.48, 0.8, c);
    vec3 lit = mix(vec3(0.16, 0.1, 0.14), vec3(0.45, 0.24, 0.2), exp(-h * 6.0));
    float fade = smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.55, 0.9, h));
    col = mix(col, lit * (0.5 + c * 0.6), cover * fade * 0.85);

    // Étoiles : masquées par les nuages et par la pollution lumineuse en bas.
    vec2 sp = dir.xz / (h + 0.3) * 260.0;
    vec2 cell = floor(sp);
    float r = hash(cell);
    vec2 offset = vec2(hash(cell + 1.7), hash(cell + 9.2)) - 0.5;
    float star = smoothstep(0.12, 0.0, length(fract(sp) - 0.5 - offset * 0.6)) * step(0.965, r);
    float twinkle = 0.6 + 0.4 * sin(uTime * (1.5 + r * 4.0) + r * 40.0);
    col += vec3(0.85, 0.9, 1.0) * star * twinkle * smoothstep(0.12, 0.45, h) * (1.0 - cover) * 0.9;
  }

  // Lune et son halo.
  float m = dot(dir, uMoonDir);
  float disc = smoothstep(0.99955, 0.99975, m);
  vec2 mp = vec2(dot(dir, normalize(cross(uMoonDir, vec3(0, 1, 0)))), dir.y - uMoonDir.y) * 900.0;
  float maria = fbm(mp * 0.08);
  col = mix(col, vec3(1.5, 1.45, 1.35) * (0.82 + maria * 0.3), disc);
  col += vec3(0.5, 0.55, 0.75) * pow(max(m, 0.0), 900.0) * 0.5;
  col += vec3(0.25, 0.28, 0.4) * pow(max(m, 0.0), 40.0) * 0.12;

  // Léger grain pour éviter le banding du dégradé.
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 255.0;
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
          uHorizon: { value: HORIZON },
          uMoonDir: { value: new Vector3(-0.35, 0.42, -0.84).normalize() },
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

const SEARCHLIGHTS = [
  { position: [-70, 150, -200], tilt: 0.45, speed: 0.11, phase: 0.8 },
  { position: [75, 165, -300], tilt: 0.38, speed: -0.08, phase: 2.6 },
  { position: [-90, 170, -420], tilt: 0.5, speed: 0.07, phase: 4 },
] as const;

// Projecteurs de DCA qui balaient le ciel depuis les toits de la skyline.
export function Searchlights() {
  const refs = useRef<(Mesh | null)[]>([]);
  const geometry = useMemo(() => {
    // Pointe à l'origine, ouverture vers +Y ; uv.y = 0 à la pointe.
    return new CylinderGeometry(9, 0.4, 260, 24, 1, true).translate(0, 130, 0);
  }, []);
  const material = useMemo(() => beamMaterial(new Color(0.6, 0.66, 0.9), 0.32), []);

  useFrame(({ clock }) => {
    SEARCHLIGHTS.forEach((light, i) => {
      const mesh = refs.current[i];
      if (!mesh) return;
      const a = light.phase + clock.elapsedTime * light.speed;
      mesh.rotation.set(light.tilt * (1 + 0.25 * Math.sin(a * 1.7)), a, 0, "YXZ");
    });
  });

  return (
    <group>
      {SEARCHLIGHTS.map((light, i) => (
        <mesh
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          position={light.position as unknown as [number, number, number]}
          geometry={geometry}
          material={material}
          frustumCulled={false}
        />
      ))}
    </group>
  );
}
