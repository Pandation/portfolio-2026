"use client";

import { forwardRef, useEffect, useMemo } from "react";
import { BufferAttribute, CylinderGeometry, type Group, MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { pixelAngle, timeUniform } from "./time";

// ---------------------------------------------------------------------------
// Toile : trois fibres de soie torsadées (pas un rayon lumineux). Le groupe
// est étiré main → accroche (hauteur 1 le long de Y) ; le vertex shader
// torsade les fibres en mètres, les écarte en patte d'oie à l'accroche et
// ajoute du mou pendant le lancer et le lâcher.
// ---------------------------------------------------------------------------

export const webUniforms = {
  uLength: { value: 1 },
  uSlack: { value: 0 },
};

const FIBERS = 3;

export const Web = forwardRef<Group>(function Web(_, ref) {
  const geometry = useMemo(() => {
    const parts = Array.from({ length: FIBERS }, (_, i) => {
      const fiber = new CylinderGeometry(0.0075, 0.0075, 1, 5, 120, true).translate(0, 0.5, 0);
      const count = fiber.getAttribute("position").count;
      fiber.setAttribute("aFiber", new BufferAttribute(new Float32Array(count).fill(i), 1));
      return fiber;
    });
    return mergeGeometries(parts);
  }, []);

  const material = useMemo(() => {
    const m = new MeshStandardMaterial({
      color: "#cfd3dd",
      roughness: 0.55,
      metalness: 0,
      emissive: "#8a90a6",
      emissiveIntensity: 0.7,
    });
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, webUniforms, { uTime: timeUniform, uPixelAngle: pixelAngle });
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
uniform float uLength;
uniform float uSlack;
uniform float uTime;
uniform float uPixelAngle;
attribute float aFiber;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
float y = transformed.y;
float L = max(uLength, 0.01);
// Torsade : environ un tour tous les 3 m, quel que soit l'étirement.
float ang = aFiber * 2.0944 + y * L * 2.1;
// Les fibres naissent ensemble au poignet et s'écartent à l'accroche.
float fan = smoothstep(0.86, 1.0, y) * min(L * 0.025, 0.45);
float r = mix(0.002, 0.011, smoothstep(0.0, 0.6 / L, y)) + fan;
transformed.xz += vec2(cos(ang), sin(ang)) * r;
// Mou : la toile ondule tant qu'elle n'est pas tendue.
float belly = sin(y * 3.14159);
transformed.x += belly * uSlack * (L * 0.05 + 0.25 * sin(y * L * 0.7 - uTime * 18.0));
transformed.z += belly * uSlack * L * 0.03;
// Jamais plus fine qu'environ un pixel : sinon la toile disparaît de loin.
float camDist = distance((modelMatrix * vec4(transformed, 1.0)).xyz, cameraPosition);
transformed.xz += normal.xz * max(camDist * uPixelAngle * 0.55 - 0.0075, 0.0);`,
        );
    };
    return m;
  }, []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  return (
    <group ref={ref} visible={false}>
      <mesh geometry={geometry} material={material} frustumCulled={false} />
    </group>
  );
});
