// Repère commun à l'image de référence (concept-front-light.png, 1024 px) et au
// modèle : une caméra virtuelle de face. La plongée visible sur les rangers
// donne sa distance. `dx` = écart à l'axe de symétrie de l'image, en pixels.
export const SIZE = 1024;
const CENTER = 512;
const GROUND = 990; // ligne du sol, sous les talons
const TOP = 23; // sommet du crâne
export const HEIGHT = 1.8;
const PX_PER_M = (GROUND - TOP) / HEIGHT;
const DISTANCE = 7;
const EYE = (GROUND - CENTER) / PX_PER_M;
const FOCAL = PX_PER_M * DISTANCE;

export const project = ([x, y, z]) => {
  const k = FOCAL / (DISTANCE - z);
  return [x * k, CENTER - (y - EYE) * k];
};
export const unproject = (dx, py, z) => {
  const k = (DISTANCE - z) / FOCAL;
  return [dx * k, EYE - (py - CENTER) * k, z];
};
// Mètres par pixel à la profondeur z.
export const pixel = (z) => (DISTANCE - z) / FOCAL;
