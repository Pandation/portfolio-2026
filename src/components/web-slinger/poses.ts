// ---------------------------------------------------------------------------
// Poses clés du héros, en rotations d'Euler (radians) par articulation.
// Repère local : +Z vers l'avant, +Y vers le haut, +X vers la gauche du héros.
//   rotation.x < 0 : membre vers l'avant (épaule, hanche) / flexion du coude
//   rotation.x > 0 : flexion du genou, buste penché vers l'avant
//   rotation.x > 0 : pointe du pied vers le bas (cheville)
//   rotation.y     : fait tourner le membre sur son axe (paume, genou)
//   rotation.z     : écarte le membre sur le côté (signe selon le côté)
// ---------------------------------------------------------------------------

export const JOINTS = [
  "spine",
  "chest",
  "head",
  "shoulderL",
  "elbowL",
  "wristL",
  "shoulderR",
  "elbowR",
  "wristR",
  "hipL",
  "kneeL",
  "ankleL",
  "hipR",
  "kneeR",
  "ankleR",
] as const;

export type Joint = (typeof JOINTS)[number];
export type Pose = Record<Joint, [number, number, number]>;

// Accroupi au bord du toit : genoux grands ouverts, dos rond, le bout des
// doigts posé entre les pieds, tête levée vers le panneau.
const perch: Pose = {
  spine: [0.56, 0, 0],
  chest: [0.34, 0, 0],
  head: [-0.85, 0, 0],
  shoulderL: [-1.05, 0, -0.25],
  elbowL: [-0.11, -1.4, 0],
  wristL: [-0.5, 0, 0],
  shoulderR: [-0.7, 0, -0.45],
  elbowR: [-1.1, 0, 0],
  wristR: [0.5, 0, 0],
  hipL: [-1.85, 0, 0.72],
  kneeL: [2.45, 0, 0],
  ankleL: [-0.14, -0.32, 0.37],
  hipR: [-1.85, 0, -0.72],
  kneeR: [2.45, 0, 0],
  ankleR: [-0.14, 0.32, -0.37],
};

// Impulsion : bras droit tendu pour tirer la toile.
const jump: Pose = {
  spine: [0.05, 0, 0],
  chest: [-0.1, 0, 0],
  head: [-0.25, 0, 0],
  shoulderL: [0.6, 0, 0.5],
  elbowL: [-0.7, 0, 0],
  wristL: [0, 0, 0],
  shoulderR: [-2.9, 0, -0.2],
  elbowR: [-0.1, 0, 0],
  wristR: [-0.3, 0, 0],
  hipL: [-1.2, 0, 0.25],
  kneeL: [1.6, 0, 0],
  ankleL: [0.6, 0, 0],
  hipR: [0.3, 0, -0.1],
  kneeR: [0.35, 0, 0],
  ankleR: [0.75, 0, 0],
};

// Suspendu à la toile, jambes en ciseaux.
const swing: Pose = {
  spine: [-0.15, 0, 0],
  chest: [-0.15, 0, 0],
  head: [0.1, 0, 0],
  shoulderL: [-0.4, 0, 1.35],
  elbowL: [-0.6, 0, 0],
  wristL: [-0.3, 0, 0],
  shoulderR: [-3.0, 0, -0.12],
  elbowR: [-0.05, 0, 0],
  wristR: [0, 0, 0],
  hipL: [-1.1, 0.2, 0.35],
  kneeL: [1.7, 0, 0],
  ankleL: [0.6, 0, 0],
  hipR: [-0.05, 0, -0.15],
  kneeR: [0.6, 0, 0],
  ankleR: [0.75, 0, 0],
};

// Groupé pour le salto.
const flip: Pose = {
  spine: [0.6, 0, 0],
  chest: [0.4, 0, 0],
  head: [0.3, 0, 0],
  shoulderL: [-1.2, 0, 0.35],
  elbowL: [-1.6, 0, 0],
  wristL: [0, 0, 0],
  shoulderR: [-1.2, 0, -0.35],
  elbowR: [-1.6, 0, 0],
  wristR: [0, 0, 0],
  hipL: [-2.1, 0, 0.3],
  kneeL: [2.4, 0, 0],
  ankleL: [0.5, 0, 0],
  hipR: [-2.1, 0, -0.3],
  kneeR: [2.4, 0, 0],
  ankleR: [0.5, 0, 0],
};

// Réception en trois appuis : main droite au sol, jambe droite tendue sur le côté.
const land: Pose = {
  spine: [0.6, 0, 0],
  chest: [0.35, 0, 0],
  head: [-0.75, 0, 0],
  shoulderL: [0.6, 0, 1.1],
  elbowL: [-0.3, 0, 0],
  wristL: [0, 0, 0],
  shoulderR: [-1.2, 0, 0.31],
  elbowR: [-0.11, 1.4, 0],
  wristR: [-0.5, 0, 0],
  hipL: [-1.9, 0, 0.45],
  kneeL: [2.2, 0, 0],
  ankleL: [0.04, -0.31, 0.26],
  hipR: [-0.17, 0, -1.21],
  kneeR: [1.1, 0, 0],
  ankleR: [-0.44, -0.09, 1.18],
};

// Debout, salut de la main droite (dernier arrêt) ; le Director agite l'avant-bras.
const greet: Pose = {
  spine: [0.02, 0, 0.05],
  chest: [-0.04, 0, 0.03],
  head: [-0.05, 0, -0.08],
  shoulderL: [0.35, 0, 0.6],
  elbowL: [-1.2, 0, -0.8],
  wristL: [0, 0, 0],
  shoulderR: [-0.15, 0, -1.5],
  elbowR: [0, 0, -1.3],
  wristR: [0.15, 2.5, 0],
  hipL: [-0.12, 0.2, 0.16],
  kneeL: [0.16, 0, 0],
  ankleL: [-0.06, -0.12, -0.14],
  hipR: [0.02, -0.1, -0.08],
  kneeR: [0.03, 0, 0],
  ankleR: [-0.06, 0.1, 0.08],
};

// Pose exacte de l'image de référence, pour comparer dans l'atelier.
const model: Pose = {
  spine: [0, 0, 0],
  chest: [0, 0, 0],
  head: [0, 0, 0],
  shoulderL: [0.092, 0.053, 0.332],
  elbowL: [-0.559, 0.313, 0],
  wristL: [0.045, 0.052, -0.009],
  shoulderR: [0.092, -0.053, -0.332],
  elbowR: [-0.559, -0.313, 0],
  wristR: [0.045, -0.052, 0.009],
  hipL: [-0.08, -0.003, 0.158],
  kneeL: [0.127, -0.004, -0.054],
  ankleL: [-0.048, -0.008, -0.104],
  hipR: [-0.08, 0.003, -0.158],
  kneeR: [0.127, 0.004, 0.054],
  ankleR: [-0.048, 0.008, 0.104],
};

export const POSES = { model, perch, jump, swing, flip, land, greet };
export type PoseName = keyof typeof POSES;

export function blendPoses(a: Pose, b: Pose, t: number, out: Pose): Pose {
  for (const joint of JOINTS) {
    const pa = a[joint];
    const pb = b[joint];
    out[joint] = [
      pa[0] + (pb[0] - pa[0]) * t,
      pa[1] + (pb[1] - pa[1]) * t,
      pa[2] + (pb[2] - pa[2]) * t,
    ];
  }
  return out;
}

export function emptyPose(): Pose {
  return Object.fromEntries(JOINTS.map((j) => [j, [0, 0, 0]])) as unknown as Pose;
}
