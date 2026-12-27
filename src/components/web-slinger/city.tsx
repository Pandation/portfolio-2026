"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  type InstancedMesh,
  type MeshBasicMaterial,
  Matrix4,
  Object3D,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { asphaltMaterial, buildCityGeometry, facadeMaterial } from "./facade";
import { type CityLayout, STREET_HALF } from "./layout";
import { Screens } from "./screens";
import { neonSignTexture } from "./textures";

function seededRandom(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function Buildings({ layout }: { layout: CityLayout }) {
  const geometry = useMemo(() => buildCityGeometry(layout), [layout]);
  const material = useMemo(() => facadeMaterial(), []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  return <mesh geometry={geometry} material={material} />;
}

// Réservoirs d'eau en bois sur les toits, si typiques de New York.
function WaterTowers({ layout }: { layout: CityLayout }) {
  const ref = useRef<InstancedMesh>(null);
  const spots = useMemo(
    () =>
      layout.blocks
        .filter((b) => b.waterTower)
        .map((b) => {
          const cx = (b.x0 + b.x1) / 2 + Math.sign(b.x0 + b.x1) * (b.x1 - b.x0) * 0.2;
          return [cx, b.height, (b.z0 + b.z1) / 2 + (b.z1 - b.z0) * 0.2] as const;
        }),
    [layout],
  );
  const geometry = useMemo(() => {
    const tank = new CylinderGeometry(1.7, 1.7, 3.4, 14).translate(0, 4.2, 0);
    const roof = new ConeGeometry(1.9, 1.4, 14).translate(0, 6.6, 0);
    const legs = [-1, 1].flatMap((x) =>
      [-1, 1].map((z) => new BoxGeometry(0.18, 2.5, 0.18).translate(x * 1.1, 1.25, z * 1.1)),
    );
    const merged = mergeGeometries([tank, roof, ...legs]);
    [tank, roof, ...legs].forEach((g) => g.dispose());
    return merged;
  }, []);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    spots.forEach(([x, y, z], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.y = i;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }, [spots]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <instancedMesh ref={ref} args={[geometry, undefined, spots.length]}>
      <meshStandardMaterial color="#7a3b3a" roughness={0.9} />
    </instancedMesh>
  );
}

// Mobilier de toit : climatiseurs, cages d'escalier, ventilations, antennes
// à feu rouge clignotant. Tenu à l'écart du héros, de la caméra et des panneaux.
function RoofClutter({ layout }: { layout: CityLayout }) {
  const { geometry, beacons } = useMemo(() => {
    const rand = seededRandom(2024);
    const parts: BufferGeometry[] = [];
    const beacons: [number, number, number][] = [];
    const keepOut: { x: number; z: number; r: number }[] = layout.stops.flatMap((stop) => [
      { x: stop.perch.x, z: stop.perch.z, r: 4 },
      { x: stop.perch.x + stop.side * 5, z: stop.perch.z + 3, r: 8 },
      { x: stop.billboard.center.x, z: stop.billboard.center.z, r: 17 },
    ]);
    const free = (x: number, z: number, r: number) =>
      keepOut.every((k) => Math.hypot(k.x - x, k.z - z) > k.r + r);

    for (const b of layout.blocks) {
      const w = b.x1 - b.x0;
      const d = b.z1 - b.z0;
      if (b.role !== "skyline") {
        const items = Math.floor(2 + rand() * 4);
        for (let k = 0; k < items; k++) {
          const x = b.x0 + 2 + rand() * (w - 4);
          const z = b.z0 + 2 + rand() * (d - 4);
          const type = rand();
          if (!free(x, z, 2.5)) continue;
          if (type < 0.5) {
            // Climatiseur avec sa grille de ventilateur.
            parts.push(new BoxGeometry(1.8, 1.1, 2.4).translate(x, b.height + 0.55, z));
            parts.push(new CylinderGeometry(0.55, 0.55, 0.12, 12).translate(x, b.height + 1.16, z));
          } else if (type < 0.75) {
            // Cage d'escalier avec auvent.
            parts.push(new BoxGeometry(3.2, 2.8, 3.6).translate(x, b.height + 1.4, z));
            parts.push(new BoxGeometry(3.6, 0.15, 4).translate(x, b.height + 2.88, z));
          } else {
            parts.push(new CylinderGeometry(0.35, 0.35, 1.6, 8).translate(x, b.height + 0.8, z));
            parts.push(new CylinderGeometry(0.55, 0.35, 0.3, 8).translate(x, b.height + 1.7, z));
          }
        }
      }
      // Antennes sur les tours les plus hautes.
      if ((b.role === "tower" || b.role === "skyline") && b.height > 95 && rand() < 0.55) {
        const x = (b.x0 + b.x1) / 2;
        const z = (b.z0 + b.z1) / 2;
        const top = b.height + (b.role === "skyline" ? b.height * 0.3 : 15);
        const mast = 8 + rand() * 18;
        parts.push(new CylinderGeometry(0.12, 0.35, mast, 6).translate(x, top + mast / 2, z));
        beacons.push([x, top + mast + 0.2, z]);
      }
    }
    const merged = mergeGeometries(parts);
    parts.forEach((p) => p.dispose());
    return { geometry: merged, beacons };
  }, [layout]);

  const beaconRef = useRef<InstancedMesh>(null);
  const beaconColor = useMemo(() => new Color(), []);

  useLayoutEffect(() => {
    const mesh = beaconRef.current;
    if (!mesh) return;
    const m = new Matrix4();
    beacons.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y, z)));
    mesh.instanceMatrix.needsUpdate = true;
  }, [beacons]);

  useFrame(({ clock }) => {
    const mesh = beaconRef.current;
    if (!mesh) return;
    // Clignotement lent, décalé d'une antenne à l'autre.
    beacons.forEach((_, i) => {
      const phase = (clock.elapsedTime * 0.8 + i * 0.37) % 1;
      const on = phase < 0.18 ? 1 : 0.06;
      mesh.setColorAt(i, beaconColor.setRGB(4 * on, 0.25 * on, 0.15 * on));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <group>
      <mesh geometry={geometry}>
        <meshStandardMaterial color="#4a3a63" roughness={0.75} metalness={0.3} />
      </mesh>
      <instancedMesh ref={beaconRef} args={[undefined, undefined, Math.max(beacons.length, 1)]}>
        <sphereGeometry args={[0.45, 8, 6]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

function Street({ layout }: { layout: CityLayout }) {
  const length = layout.zStart - layout.zEnd;
  const midZ = (layout.zStart + layout.zEnd) / 2;
  const dashes = Math.floor(length / 8);
  const lampCount = Math.floor(length / 22);
  const dashRef = useRef<InstancedMesh>(null);
  const lampRef = useRef<InstancedMesh>(null);
  const bulbRef = useRef<InstancedMesh>(null);
  const asphalt = useMemo(() => asphaltMaterial(layout.zStart, 22, STREET_HALF - 2.2), [layout.zStart]);
  useEffect(() => () => asphalt.dispose(), [asphalt]);

  useLayoutEffect(() => {
    const m = new Matrix4();
    for (let i = 0; i < dashes; i++) {
      m.makeTranslation(0, 0.02, layout.zStart - i * 8);
      dashRef.current?.setMatrixAt(i, m);
    }
    for (let i = 0; i < lampCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = layout.zStart - i * 22;
      m.makeTranslation(side * (STREET_HALF - 1.2), 3.5, z);
      lampRef.current?.setMatrixAt(i, m);
      m.makeTranslation(side * (STREET_HALF - 2.2), 7, z);
      bulbRef.current?.setMatrixAt(i, m);
    }
    for (const ref of [dashRef, lampRef, bulbRef]) {
      if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
    }
  }, [dashes, lampCount, layout.zStart]);

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, midZ]} material={asphalt}>
        <planeGeometry args={[600, length + 400]} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (STREET_HALF - 1.5), 0.12, midZ]}>
          <boxGeometry args={[3, 0.24, length]} />
          <meshStandardMaterial color="#3d2c50" roughness={0.8} />
        </mesh>
      ))}
      <instancedMesh ref={dashRef} args={[undefined, undefined, dashes]}>
        <boxGeometry args={[0.25, 0.02, 3]} />
        <meshBasicMaterial color="#c9a227" />
      </instancedMesh>
      <instancedMesh ref={lampRef} args={[undefined, undefined, lampCount]}>
        <cylinderGeometry args={[0.1, 0.12, 7, 6]} />
        <meshStandardMaterial color="#2a1c3f" />
      </instancedMesh>
      <instancedMesh ref={bulbRef} args={[undefined, undefined, lampCount]}>
        <boxGeometry args={[1.4, 0.18, 0.4]} />
        <meshBasicMaterial color={new Color(2, 1.5, 0.9)} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

// Taxis jaunes et voitures qui défilent dans l'avenue, jusqu'à la tour centrale.
function Traffic({ layout }: { layout: CityLayout }) {
  const COUNT = 46;
  const ref = useRef<InstancedMesh>(null);
  const bodyRef = useRef<InstancedMesh>(null);
  const cars = useMemo(() => {
    const rand = seededRandom(42);
    const length = layout.zStart - layout.hub.z1;
    return Array.from({ length: COUNT }, (_, i) => {
      const towardCamera = i % 2 === 0;
      return {
        towardCamera,
        x: (towardCamera ? -1 : 1) * (2.2 + (rand() < 0.5 ? 0 : 3.4)),
        z: layout.hub.z1 + rand() * length,
        speed: 14 + rand() * 12,
      };
    });
  }, [layout]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const head = new Color(3.2, 3, 2.7);
    const tail = new Color(3, 0.15, 0.1);
    cars.forEach((car, i) => mesh.setColorAt(i, car.towardCamera ? head : tail));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    const bodies = bodyRef.current;
    if (!bodies) return;
    const paints = ["#ffb400", "#ffb400", "#e8336d", "#ffb400", "#3a5bd9"].map((p) => new Color(p));
    cars.forEach((_, i) => bodies.setColorAt(i, paints[i % paints.length]));
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  }, [cars]);

  // Position calculée à partir du temps : pas d'état à faire évoluer.
  useFrame(({ clock }) => {
    const mesh = ref.current;
    const bodies = bodyRef.current;
    if (!mesh || !bodies) return;
    const end = layout.hub.z1;
    const length = layout.zStart - end;
    const matrix = new Matrix4();
    cars.forEach((car, i) => {
      const dir = car.towardCamera ? 1 : -1;
      const travelled = dir * car.speed * clock.elapsedTime;
      const z = end + ((((car.z - end + travelled) % length) + length) % length);
      mesh.setMatrixAt(i, matrix.makeTranslation(car.x, 0.7, z));
      // Carrosserie derrière les phares (ou devant les feux arrière).
      bodies.setMatrixAt(i, matrix.makeTranslation(car.x, 0.75, z - dir * 2.2));
    });
    mesh.instanceMatrix.needsUpdate = true;
    bodies.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={ref} args={[undefined, undefined, COUNT]}>
        <boxGeometry args={[1.5, 0.22, 0.3]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={bodyRef} args={[undefined, undefined, COUNT]}>
        <boxGeometry args={[1.85, 1.2, 4.3]} />
        <meshStandardMaterial roughness={0.6} />
      </instancedMesh>
    </group>
  );
}

const SIGNS = [
  { text: "CLAUDE CODE", color: "#f97316" },
  { text: "THREE.JS", color: "#22d3ee" },
  { text: "NEXT.JS", color: "#f4f4f6" },
  { text: "TYPESCRIPT", color: "#3b82f6" },
  { text: "PANDA", color: "#f4f4f6" },
  { text: "REACT", color: "#22d3ee" },
  { text: "OPEN 24/7", color: "#ec4899" },
  { text: "WEBGL", color: "#8b5cf6" },
  { text: "DEPLOY", color: "#34d399" },
];

// Enseignes néon : en drapeau (verticales) ou à plat sur les façades.
function NeonSigns({ layout }: { layout: CityLayout }) {
  const signs = useMemo(() => {
    const out: {
      key: string;
      position: [number, number, number];
      rotationY: number;
      size: [number, number];
      vertical: boolean;
      sign: (typeof SIGNS)[number];
    }[] = [];
    let n = 0;
    for (let z = layout.zStart - 30; z > layout.zEnd + 40; z -= 17) {
      const side = n % 2 === 0 ? 1 : -1;
      const vertical = n % 3 !== 1;
      const sign = SIGNS[n % SIGNS.length];
      const y = 7 + ((n * 5) % 12);
      if (vertical) {
        out.push({
          key: `s${n}`,
          position: [side * (STREET_HALF - 1.1), y, z],
          rotationY: 0,
          size: [1.8, 7.2],
          vertical,
          sign,
        });
      } else {
        out.push({
          key: `s${n}`,
          position: [side * (STREET_HALF - 0.05), y, z],
          rotationY: -side * Math.PI * 0.5,
          size: [9, 2.25],
          vertical,
          sign,
        });
      }
      n++;
    }
    return out;
  }, [layout]);

  const textures = useMemo(
    () =>
      new Map(
        SIGNS.flatMap((s) => [
          [`${s.text}|v`, neonSignTexture(s.text, s.color, true)],
          [`${s.text}|h`, neonSignTexture(s.text, s.color, false)],
        ]),
      ),
    [],
  );
  useEffect(() => () => textures.forEach((t) => t.dispose()), [textures]);

  // Une enseigne sur cinq a un néon fatigué qui grésille par moments.
  const materials = useRef<(MeshBasicMaterial | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    materials.current.forEach((m, i) => {
      if (!m || i % 5 !== 2) return;
      const burst = Math.sin(t * 0.7 + i * 2.1) > 0.75;
      const flicker = burst && Math.sin(t * 61 + i) * Math.sin(t * 23) > 0.1 ? 0.15 : 1.6;
      m.color.setScalar(flicker);
    });
  });

  return (
    <group>
      {signs.map((s, i) => (
        <mesh key={s.key} position={s.position} rotation-y={s.rotationY}>
          <planeGeometry args={s.size} />
          <meshBasicMaterial
            ref={(m) => {
              materials.current[i] = m;
            }}
            map={textures.get(`${s.sign.text}|${s.vertical ? "v" : "h"}`)}
            color={new Color(1.6, 1.6, 1.6)}
            toneMapped={false}
            side={DoubleSide}
          />
        </mesh>
      ))}
    </group>
  );
}

export function City({ layout }: { layout: CityLayout }) {
  return (
    <group>
      <Buildings layout={layout} />
      <WaterTowers layout={layout} />
      <RoofClutter layout={layout} />
      <Street layout={layout} />
      <Traffic layout={layout} />
      <NeonSigns layout={layout} />
      <Screens layout={layout} />
    </group>
  );
}
