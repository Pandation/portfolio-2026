"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  BufferGeometry,
  Euler,
  InstancedBufferAttribute,
  type InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { type CityLayout, STREET_HALF } from "./layout";
import { HAZE } from "./sky";
import { AD_COUNT, adAtlasTexture } from "./textures";
import { timeUniform } from "./time";

// ---------------------------------------------------------------------------
// Les écrans géants de Times Square : des publicités dessinées sur une
// planche unique, réparties sur les façades de l'avenue, sur les tours du
// second plan et empilées sur la tour centrale. Chaque écran change de
// publicité à son rythme, avec un volet. Deux appels de rendu pour le tout.
// ---------------------------------------------------------------------------

type Screen = { position: [number, number, number]; yaw: number; size: [number, number]; gain: number };

function placeScreens(layout: CityLayout) {
  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const wide: Screen[] = [];
  const tall: Screen[] = [];

  // Empile des écrans sur une façade de largeur `span`, entre deux hauteurs.
  const stack = (at: (y: number) => Screen["position"], yaw: number, span: number, from: number, to: number, gain: number) => {
    let y = from;
    while (y < to - 5) {
      const portrait = rand() < 0.4 && to - y > 12;
      const w = portrait ? Math.min(span * 0.55, 8, (to - y) / 2) : Math.min(span * (0.7 + rand() * 0.2), 17, (to - y) * 2);
      const h = portrait ? w * 2 : w / 2;
      if (w > 4) (portrait ? tall : wide).push({ position: at(y + h / 2), yaw, size: [w, h], gain });
      y += h + 1.2 + rand() * 7;
    }
  };

  for (const b of layout.blocks) {
    if (b === layout.hub) continue;
    const side = Math.sign(b.x0 + b.x1);
    const inner = side > 0 ? b.x0 : b.x1;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const toStreet = (-side * Math.PI) / 2;
    if (b.role === "skyline") {
      // Second plan : quelques écrans perchés, face à l'avenue ou au visiteur.
      if (rand() < 0.75) {
        const y = 38 + rand() * 35;
        if (y + 14 < b.height) stack((v) => [inner - side * 0.4, v, cz], toStreet, b.z1 - b.z0, y, Math.min(y + 16, b.height - 3), 0.75);
      }
      continue;
    }
    if (Math.abs(inner) === STREET_HALF && rand() < 0.85) {
      stack((v) => [inner - side * 0.4, v, cz], toStreet, b.z1 - b.z0, 8 + rand() * 5, Math.min(b.height - 3, 62), 0.95);
    }
    // Pignon tourné vers le visiteur, visible au-dessus des toits voisins.
    if (b.role !== "perch" && b.height > 48 && rand() < 0.8) {
      stack((v) => [cx, v, b.z1 + 0.3], 0, b.x1 - b.x0, 46, Math.min(b.height - 4, 90), 0.9);
    }
  }

  // Tour centrale : pile d'écrans sur toute la hauteur.
  const { hub } = layout;
  const w = hub.x1 - hub.x0 - 1;
  for (let y = 7; y + w / 2 < hub.height; y += w / 2 + 0.6) {
    wide.push({ position: [0, y + w / 4, hub.z1 + 0.3], yaw: 0, size: [w, w / 2], gain: 1.15 });
  }
  return { wide, tall };
}

function ScreenSet({ screens, portrait }: { screens: Screen[]; portrait: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const [cols, rows] = portrait ? [4, 2] : [2, 4];

  const geometry = useMemo<BufferGeometry>(() => {
    const geo = new PlaneGeometry(1, 1);
    const data = new Float32Array(screens.length * 2);
    screens.forEach((s, i) => data.set([(i * 0.618034) % 1, s.gain], i * 2));
    geo.setAttribute("aScreen", new InstancedBufferAttribute(data, 2));
    return geo;
  }, [screens]);

  const atlas = useMemo(() => adAtlasTexture(portrait), [portrait]);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: {
          uTime: timeUniform,
          uAtlas: { value: atlas },
          uGrid: { value: [cols, rows] },
          uHaze: { value: HAZE },
        },
        vertexShader: /* glsl */ `
          attribute vec2 aScreen;
          varying vec2 vUv;
          varying float vDist;
          flat varying vec2 vScreen;
          void main() {
            vUv = uv;
            vScreen = aScreen;
            vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
            vDist = -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform sampler2D uAtlas;
          uniform vec2 uGrid;
          uniform vec3 uHaze;
          varying vec2 vUv;
          varying float vDist;
          flat varying vec2 vScreen;

          vec3 ad(float index, vec2 grad1, vec2 grad2) {
            vec2 cell = vec2(mod(index, uGrid.x), uGrid.y - 1.0 - floor(index / uGrid.x));
            // Dérivées explicites : pas de couture entre deux cases.
            return textureGrad(uAtlas, (cell + clamp(vUv, 0.004, 0.996)) / uGrid, grad1 / uGrid, grad2 / uGrid).rgb;
          }

          void main() {
            // Une nouvelle publicité toutes les 6 à 10 s, révélée par un volet.
            float period = 6.0 + vScreen.x * 4.0;
            float t = uTime / period + vScreen.x * 8.0;
            float slot = floor(t);
            float wipe = clamp(fract(t) * period / 0.5, 0.0, 1.0);
            float first = floor(vScreen.x * 64.0);
            float current = mod(first + slot * 3.0, ${AD_COUNT}.0);
            float previous = mod(first + (slot - 1.0) * 3.0, ${AD_COUNT}.0);
            vec2 gx = dFdx(vUv);
            vec2 gy = dFdy(vUv);
            vec3 col = mix(ad(previous, gx, gy), ad(current, gx, gy), step(vUv.x * 0.8 + vUv.y * 0.2, wipe));
            // Cadre sombre du caisson.
            vec2 b = min(vUv, 1.0 - vUv);
            col = mix(vec3(0.03, 0.01, 0.06), col, step(0.018, min(b.x, b.y)));
            col *= vScreen.y;
            col = mix(col, uHaze, smoothstep(70.0, 460.0, vDist) * 0.8);
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [atlas, cols, rows],
  );

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new Matrix4();
    const q = new Quaternion();
    screens.forEach((s, i) => {
      q.setFromEuler(new Euler(0, s.yaw, 0));
      mesh.setMatrixAt(i, m.compose(new Vector3(...s.position), q, new Vector3(s.size[0], s.size[1], 1)));
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [screens]);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      atlas.dispose();
    },
    [geometry, material, atlas],
  );

  return <instancedMesh ref={ref} args={[geometry, material, screens.length]} frustumCulled={false} />;
}

export function Screens({ layout }: { layout: CityLayout }) {
  const { wide, tall } = useMemo(() => placeScreens(layout), [layout]);
  const { hub } = layout;
  const z = (hub.z0 + hub.z1) / 2;
  return (
    <group>
      <ScreenSet screens={wide} portrait={false} />
      <ScreenSet screens={tall} portrait />
      {/* Mât et boule du Nouvel An au sommet de la tour centrale */}
      <mesh position={[0, hub.height + 9, z]}>
        <cylinderGeometry args={[0.2, 0.45, 18, 8]} />
        <meshStandardMaterial color="#3a2458" />
      </mesh>
      <mesh position={[0, hub.height + 15, z]}>
        <icosahedronGeometry args={[2.6, 1]} />
        <meshStandardMaterial color="#ffd0f0" emissive="#ff5fb0" emissiveIntensity={0.9} flatShading />
      </mesh>
    </group>
  );
}
