"use client";

import { useEffect, useMemo } from "react";
import { BlendFunction, Effect, EffectAttribute } from "postprocessing";

// ---------------------------------------------------------------------------
// Passe « bande dessinée imprimée », inspirée des films d'animation façon
// comics : contours encrés (ruptures de profondeur), trame de points,
// hachures dans les ombres et couleurs mal calées à l'impression. Les effets
// montent avec la distance : le héros et le panneau du projet restent nets,
// le décalage des couleurs remplace le flou de profondeur du décor.
// ---------------------------------------------------------------------------

const fragmentShader = /* glsl */ `
// Inverse de la distance : linéaire à l'écran sur un plan, donc un laplacien
// non nul signale une vraie arête et jamais une façade vue de biais.
float invZ(vec2 uv) {
  return 1.0 / max(-getViewZ(readDepth(uv)), 0.01);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  float c = invZ(uv);
  float dist = 1.0 / c;
  float far = smoothstep(48.0, 110.0, dist);

  // Couleurs mal calées : rouge et bleu glissent de part et d'autre.
  vec2 shift = vec2(0.0024, 0.0008) * far * vec2(1.0, aspect);
  vec3 col = clamp(inputColor.rgb, 0.0, 4.0);
  col.r = min(texture2D(inputBuffer, uv + shift).r, 4.0);
  col.b = min(texture2D(inputBuffer, uv - shift).b, 4.0);

  float luma = dot(min(col, vec3(1.0)), vec3(0.3, 0.55, 0.15));

  // Trame de points à 45°, taille proportionnelle à la hauteur de l'image.
  vec2 px = vec2(uv.x * aspect, uv.y);
  vec2 grid = mat2(0.7071, -0.7071, 0.7071, 0.7071) * px * 115.0;
  float dotDist = length(fract(grid) - 0.5);
  float aa = 115.0 * texelSize.y;
  // Le point grossit quand l'image s'assombrit.
  float radius = mix(0.52, 0.12, smoothstep(0.0, 0.7, luma));
  float ink = 1.0 - smoothstep(radius - aa, radius + aa, dotDist);
  float strength = mix(0.08, 0.32, far);
  col *= 1.0 - ink * strength;
  col += (1.0 - ink) * strength * 0.22 * col;

  // Hachures dans les ombres profondes du décor.
  float line = abs(fract((px.x + px.y) * 95.0) - 0.5);
  float hatch = 1.0 - smoothstep(0.12, 0.12 + aa, line);
  col += hatch * far * (1.0 - smoothstep(0.02, 0.1, luma)) * vec3(0.05, 0.02, 0.09);

  // Contours encrés, estompés au loin pour ne pas noircir la skyline.
  vec2 e = texelSize * max(1.0, 1.0 / (texelSize.y * 900.0));
  float lap = invZ(uv + vec2(e.x, 0.0)) + invZ(uv - vec2(e.x, 0.0)) + invZ(uv + vec2(0.0, e.y)) + invZ(uv - vec2(0.0, e.y)) - 4.0 * c;
  float edge = smoothstep(0.03, 0.09, abs(lap) / c) * (1.0 - smoothstep(130.0, 330.0, dist));
  col = mix(col, vec3(0.012, 0.004, 0.03), edge * 0.85);

  outputColor = vec4(col, inputColor.a);
}`;

class ComicEffect extends Effect {
  constructor() {
    super("ComicEffect", fragmentShader, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.NORMAL,
    });
  }
}

export function Comic() {
  const effect = useMemo(() => new ComicEffect(), []);
  useEffect(() => () => effect.dispose(), [effect]);
  return <primitive object={effect} dispose={null} />;
}
