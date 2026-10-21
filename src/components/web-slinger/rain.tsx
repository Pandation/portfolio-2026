"use client";

import { useEffect, useMemo } from "react";
import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, ShaderMaterial } from "three";
import { timeUniform } from "./time";

// ---------------------------------------------------------------------------
// Bruine : des traits fins qui tombent dans une boîte centrée sur la caméra.
// Les positions sont repliées dans le shader (modulo) : aucune mise à jour
// côté CPU, la pluie reste fixe dans le monde quand la caméra se déplace.
// ---------------------------------------------------------------------------

const COUNT = 1800;
const BOX = [70, 50, 70] as const;

export function Rain() {
  const geometry = useMemo(() => {
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const base = new Float32Array(COUNT * 2 * 3);
    const end = new Float32Array(COUNT * 2);
    for (let i = 0; i < COUNT; i++) {
      const x = rand() * BOX[0];
      const y = rand() * BOX[1];
      const z = rand() * BOX[2];
      base.set([x, y, z, x, y, z], i * 6);
      end[i * 2 + 1] = 1;
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(base, 3));
    geo.setAttribute("aEnd", new Float32BufferAttribute(end, 1));
    return geo;
  }, []);

  const material = useMemo(
    () =>
      new ShaderMaterial({
        uniforms: { uTime: timeUniform },
        vertexShader: /* glsl */ `
          uniform float uTime;
          attribute float aEnd;
          varying float vFade;
          const vec3 BOX = vec3(${BOX.join(".0, ")}.0);
          const vec3 VEL = vec3(-3.0, -26.0, 1.5);
          void main() {
            vec3 p = position + VEL * uTime;
            // Repli autour de la caméra.
            p = cameraPosition + mod(p - cameraPosition, BOX) - BOX * 0.5;
            vec3 center = p;
            p -= VEL * 0.022 * aEnd;
            float d = length(center - cameraPosition);
            vFade = smoothstep(3.0, 8.0, d) * (1.0 - smoothstep(18.0, 30.0, d));
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying float vFade;
          void main() {
            gl_FragColor = vec4(vec3(0.55, 0.6, 0.75) * 0.16 * vFade, 1.0);
          }`,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    [],
  );

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  return <lineSegments geometry={geometry} material={material} frustumCulled={false} />;
}
