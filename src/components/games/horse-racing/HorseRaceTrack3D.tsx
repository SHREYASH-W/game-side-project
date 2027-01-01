'use client';

import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

import type { Horse } from '@/lib/games/horse-racing';

const HORSE_FILES = ['bay-horse', 'friesian-horse', 'race-horse', 'war-horse', 'western-horse'];
const HORSE_URLS = HORSE_FILES.map((model) => `/models/horse-racing/${model}.glb`);

/**
 * Single horse runner. Uses Drei's globally-cached useGLTF so each model
 * file is fetched once regardless of how many horses share it. The mesh is
 * cloned per horse so each can animate independently.
 */
function HorseRunner({
  horse,
  lane,
  laneCount,
  rank,
  startedAt,
  raceSeconds,
  finishOrder,
}: {
  horse: Horse;
  lane: number;
  laneCount: number;
  rank: number;
  startedAt: string | null;
  raceSeconds: number;
  finishOrder: string[] | null;
}) {
  const group = useRef<THREE.Group | null>(null);
  const clock = useRef(new THREE.Clock());

  const gltf = useGLTF(`/models/horse-racing/${horse.model}.glb`);
  const { actions } = useAnimations(gltf.animations, group);
  const modelRef = useRef<THREE.Object3D | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const gallopRef = useRef<THREE.AnimationAction | null>(null);

  useEffect(() => {
    const clone = cloneSkeleton(gltf.scene);
    clone.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    const bounds = new THREE.Box3().setFromObject(clone);
    const size3 = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    clone.scale.setScalar(1.05 / Math.max(size3.y, 0.01));
    clone.position.set(-center.x, -bounds.min.y, -center.z);

    const mixer = new THREE.AnimationMixer(clone);
    const gallop =
      gltf.animations.find((clip) => clip.name === 'Gallop') ?? gltf.animations[0];
    if (gallop) {
      const action = mixer.clipAction(gallop, clone);
      action.setEffectiveTimeScale(1.4);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = true;
      action.play();
      gallopRef.current = action;
    }
    mixerRef.current = mixer;
    modelRef.current = clone;
    group.current?.add(clone);
    return () => {
      mixerRef.current?.stopAllAction();
      mixerRef.current = null;
      gallopRef.current = null;
      if (group.current && clone.parent === group.current) {
        group.current.remove(clone);
      }
    };
  }, [gltf]);

  useFrame((state, delta) => {
    if (!group.current) return;
    clock.current.getDelta();

    if (mixerRef.current) mixerRef.current.update(delta);

    const t = clock.current.getElapsedTime();
    const bob = Math.sin(t * 14) * 0.035;
    const lean = Math.cos(t * 10) * 0.015;

    if (!startedAt) {
      group.current.position.set(-5.4, bob, 0);
      group.current.rotation.set(0, Math.PI / 2 + lean, 0);
      return;
    }

    const elapsed = Math.max(0, (Date.now() - new Date(startedAt).getTime()) / 1000);
    const rankBoost = Math.max(0, laneCount - rank) * 0.006;
    const progress = Math.min(1, (elapsed / Math.max(raceSeconds, 1)) * (1 + rankBoost));
    const ease = 1 - Math.pow(1 - progress, 3);
    group.current.position.set(-5.4 + ease * 10.5, bob, 0);
    group.current.rotation.set(0, Math.PI / 2 + lean, 0);

    if (gallopRef.current) {
      gallopRef.current.setEffectiveTimeScale(1.2 + progress * 1.6);
    }
  });

  const laneZ = useMemo(
    () => ((laneCount - 1) / 2 - lane) * 0.72,
    [lane, laneCount],
  );

  return (
    <group ref={group} position={[-5.4, 0, laneZ]} scale={0.76}>
      {modelRef.current && <primitive object={modelRef.current} />}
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

  const rankByHorse = useMemo(() => {
    const map = new Map<string, number>();
    if (finishOrder) {
      finishOrder.forEach((id, index) => map.set(id, index + 1));
    }
    return map;
  }, [finishOrder]);

  return (
    <>
      <color attach="background" args={['#08120e']} />
      <fog attach="fog" args={['#08120e', 14, 27]} />
      <ambientLight intensity={1.1} />
      <hemisphereLight args={['#fff0d0', '#123527', 1.2]} />
      <directionalLight
        position={[-4, 9, 5]}
        intensity={2.5}
        color="#ffe3ad"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <pointLight position={[2, 4, -4]} intensity={18} color="#d6b66e" distance={18} />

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
        const rank = rankByHorse.get(horse.id) ?? horses.length - lane;
        return (
          <group key={horse.id}>
            <mesh position={[0, 0.065, ((horses.length - 1) / 2 - lane) * 0.72]}>
              <boxGeometry args={[11.85, 0.018, 0.018]} />
              <meshStandardMaterial
                color={lane % 2 === 0 ? '#947948' : '#54715c'}
                roughness={0.8}
              />
            </mesh>
            <HorseRunner
              horse={horse}
              lane={lane}
              laneCount={horses.length}
              rank={rank}
              startedAt={startedAt}
              raceSeconds={raceSeconds}
              finishOrder={finishOrder}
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
      <Canvas
        camera={{ position: [0, 7.6, 13], fov: 40 }}
        dpr={[1, 1.4]}
        shadows
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
      >
        <Suspense fallback={null}>
          <TrackScene
            horses={horses}
            finishOrder={finishOrder}
            startedAt={startedAt}
            raceSeconds={raceSeconds}
          />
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

for (const url of HORSE_URLS) {
  void useGLTF.preload(url);
}
