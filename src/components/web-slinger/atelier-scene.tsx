"use client";

import { useEffect, useRef, useState } from "react";
import { OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import type { Group } from "three";
import { Hero, resolveRig } from "./hero";
import { JOINTS, type PoseName, POSES } from "./poses";

const NAMES = Object.keys(POSES) as PoseName[];

function PosedHero({ pose }: { pose: PoseName }) {
  const ref = useRef<Group>(null);
  useEffect(() => {
    if (!ref.current) return;
    const { joints } = resolveRig(ref.current);
    for (const name of JOINTS) joints[name].rotation.set(...POSES[pose][name]);
  }, [pose]);
  return <Hero ref={ref} />;
}

// Même cadrage que l'image de référence (concept-front-light.png) : dans la
// pose « model », le héros s'y superpose.
// Le héros seul, sous tous les angles (glisser pour tourner, molette pour zoomer).
export default function AtelierScene() {
  const [pose, setPose] = useState<PoseName>("model");
  const [spin, setSpin] = useState(false);

  return (
    <div className="relative h-dvh w-full">
      <Canvas dpr={[1, 2]} camera={{ fov: 15.5, position: [0, 0.89, 7] }}>
        <color attach="background" args={["#2a2f45"]} />
        <hemisphereLight args={["#cdd6ff", "#3a2f3a", 1.1]} />
        <directionalLight position={[2, 4, 4]} intensity={2} />
        <directionalLight position={[-3, 3, -4]} intensity={1.6} color="#c9d4ff" />
        <PosedHero pose={pose} />
        <OrbitControls target={[0, 0.89, 0]} autoRotate={spin} autoRotateSpeed={3} />
      </Canvas>
      <div className="absolute inset-x-0 bottom-6 flex flex-wrap justify-center gap-2">
        {NAMES.map((name) => (
          <button
            key={name}
            onClick={() => setPose(name)}
            aria-pressed={pose === name}
            className="rounded-full border border-white/20 bg-black/40 px-4 py-2 text-sm aria-pressed:bg-white aria-pressed:text-black"
          >
            {name}
          </button>
        ))}
        <button
          onClick={() => setSpin(!spin)}
          aria-pressed={spin}
          className="rounded-full border border-white/20 bg-black/40 px-4 py-2 text-sm aria-pressed:bg-white aria-pressed:text-black"
        >
          rotation
        </button>
      </div>
    </div>
  );
}
