'use client';

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

import type { Horse } from '@/lib/games/horse-racing';

const HORSE_FILES = ['bay-horse', 'friesian-horse', 'race-horse', 'war-horse', 'western-horse'];
const HORSE_URLS = HORSE_FILES.map((model) => `/models/horse-racing/${model}.glb`);

function HorseRunner({
  horse,
  lane,
  laneCount,
  rank,
  startedAt,
  raceSeconds,
}: {
  horse: Horse;
  lane: number;
  laneCount: number;
  rank: number;
  startedAt: string | null;
  raceSeconds: number;
}) {
  const group = useRef<THREE.Group>(null);
  const gltf = useGLTF(`/models/horse-racing/${horse.model}.glb`);
  const { actions } = useAnimations(gltf.animations, group);
  const model = useMemo(() => {
    const clone = cloneSkeleton(gltf.scene);
    clone.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    const bounds = new THREE.Box3().setFromObject(clone);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    clone.scale.setScalar(1.05 / Math.max(size.y, 0.01));
    clone.position.set(-center.x, -bounds.min.y, -center.z);
    return clone;
  }, [gltf.scene]);

  const isRunning = Boolean(startedAt);
  useEffect(() => {
    const action = actions[isRunning ? 'Gallop' : 'Idle'] ?? Object.values(actions)[0];
    if (!action) return;
    action.reset().fadeIn(0.25).play();
    return () => { action.fadeOut(0.2); };
  }, [actions, isRunning]);

  useFrame(() => {
    if (!group.current) return;
    if (!startedAt) {
      group.current.position.x = -5.4;
      return;
    }
    const elapsed = Math.max(0, (Date.now() - new Date(startedAt).getTime()) / 1000);
    const rankBoost = Math.max(0, laneCount - rank) * 0.008;
    const progress = Math.min(1, (elapsed / Math.max(raceSeconds, 1)) * (1 + rankBoost));
    group.current.position.x = -5.4 + progress * 10.5;
  });

  const laneZ = ((laneCount - 1) / 2 - lane) * 0.72;
  return (
    <group ref={group} position={[-5.4, 0, laneZ]} scale={0.76}>
      <primitive object={model} rotation={[0, Math.PI / 2, 0]} />
      <pointLight position={[0, 1.2, 0]} color={horse.color} intensity={0.45} distance={2} />
    </group>
  );
}

function TrackScene({
  horses,
  finishOrder,
  startedAt,
  raceSeconds,
}: {
  horses: Horse[];
  finishOrder: string[] | null;
  startedAt: string | null;
  raceSeconds: number;
}) {
  const trackDepth = Math.max(7.2, horses.length * 0.72 + 1.1);
  return (
    <>
      <color attach="background" args={['#08120e']} />
      <fog attach="fog" args={['#08120e', 14, 27]} />
      <ambientLight intensity={1.1} />
      <hemisphereLight args={['#fff0d0', '#123527', 1.2]} />
      <directionalLight position={[-4, 9, 5]} intensity={3} color="#ffe3ad" castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} />
      <pointLight position={[2, 4, -4]} intensity={26} color="#d6b66e" distance={18} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.13, 0]} receiveShadow>
        <planeGeometry args={[15, trackDepth + 1]} />
        <meshStandardMaterial color="#102b1e" roughness={0.94} />
      </mesh>
      <mesh position={[0, -0.07, 0]} receiveShadow>
        <boxGeometry args={[12.6, 0.18, trackDepth]} />
        <meshStandardMaterial color="#6c3827" roughness={0.88} />
      </mesh>
      <mesh position={[0, 0.025, 0]} receiveShadow>
        <boxGeometry args={[12.1, 0.06, trackDepth - 0.45]} />
        <meshStandardMaterial color="#174832" roughness={0.92} />
      </mesh>

      {horses.map((horse, lane) => {
        const laneZ = ((horses.length - 1) / 2 - lane) * 0.72;
        return (
          <group key={horse.id}>
            <mesh position={[0, 0.065, laneZ]}>
              <boxGeometry args={[11.85, 0.018, 0.018]} />
              <meshStandardMaterial color={lane % 2 === 0 ? '#947948' : '#54715c'} roughness={0.8} />
            </mesh>
            <HorseRunner
              horse={horse}
              lane={lane}
              laneCount={horses.length}
              rank={finishOrder?.indexOf(horse.id) ?? horses.length - lane}
              startedAt={startedAt}
              raceSeconds={raceSeconds}
            />
          </group>
        );
      })}

      <mesh position={[5.08, 0.14, 0]}>
        <boxGeometry args={[0.06, 0.025, trackDepth - 0.45]} />
        <meshStandardMaterial color="#f1ddad" emissive="#d6b66e" emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[-5.5, 0.14, 0]}>
        <boxGeometry args={[0.05, 0.025, trackDepth - 0.45]} />
        <meshStandardMaterial color="#d6b66e" />
      </mesh>
      <gridHelper args={[15, 30, '#4b6b56', '#294637']} position={[0, -0.025, 0]} />
    </>
  );
}

export function HorseRaceTrack3D({
  horses,
  finishOrder,
  startedAt,
  raceSeconds,
}: {
  horses: Horse[];
  finishOrder: string[] | null;
  startedAt: string | null;
  raceSeconds: number;
}) {
  return (
    <div className="relative h-[250px] overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[#08120e] sm:h-[340px] lg:h-[390px]">
      <Canvas camera={{ position: [0, 7.4, 12.4], fov: 40 }} dpr={[1, 1.4]} shadows gl={{ antialias: true, alpha: false }}>
        <Suspense fallback={null}>
          <TrackScene horses={horses} finishOrder={finishOrder} startedAt={startedAt} raceSeconds={raceSeconds} />
        </Suspense>
      </Canvas>
      {!startedAt && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
          <span className="rounded-full border border-white/10 bg-black/45 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/65 backdrop-blur-md">
            Trackside · Live paddock
          </span>
        </div>
      )}
    </div>
  );
}

for (const url of HORSE_URLS) useGLTF.preload(url);
