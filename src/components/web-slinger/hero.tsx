"use client";

import { useEffect, useMemo } from "react";
import { useLoader, useThree } from "@react-three/fiber";
import { FileLoader, type Group, type Object3D, PMREMGenerator, TextureLoader } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BODY_URL, buildBody, COSTUME_URL, prepareCostume } from "./body";
import { type Joint, JOINTS } from "./poses";

export { HIP_HEIGHT } from "./body";

// ---------------------------------------------------------------------------
// Le Web Slinger : Pandaman, d'après l'image de référence (voir body.ts).
// Le Director pilote ses os, nommés comme les articulations des poses.
// ---------------------------------------------------------------------------

export type HeroRig = {
  root: Group;
  hips: Object3D;
  joints: Record<Joint, Object3D>;
  footL: Object3D;
  footR: Object3D;
  handR: Object3D;
};

// Les os sont nommés : on les retrouve par leur nom.
export function resolveRig(root: Group): HeroRig {
  const get = (name: string) => root.getObjectByName(name)!;
  return {
    root,
    hips: get("hips"),
    joints: Object.fromEntries(JOINTS.map((j) => [j, get(j)])) as Record<Joint, Object3D>,
    footL: get("footL"),
    footR: get("footR"),
    handR: get("handR"),
  };
}

export function Hero({ ref }: { ref: React.Ref<Group> }) {
  const gl = useThree((state) => state.gl);
  // Environnement studio généré localement : reflets satinés sur la
  // héros uniquement (la ville garde son éclairage de nuit).
  const env = useMemo(() => {
    const pmrem = new PMREMGenerator(gl);
    const target = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    return target;
  }, [gl]);
  // Suspend la scène le temps du chargement : l'écran d'attente reste affiché.
  const file = useLoader(FileLoader, BODY_URL, (loader) => loader.setResponseType("arraybuffer")) as ArrayBuffer;
  const costume = useLoader(TextureLoader, COSTUME_URL);
  const body = useMemo(() => buildBody(file, prepareCostume(costume), env.texture), [file, costume, env]);
  useEffect(
    () => () => {
      body.dispose();
      env.dispose();
    },
    [body, env],
  );

  return (
    <group ref={ref}>
      <primitive object={body.object} />
    </group>
  );
}
