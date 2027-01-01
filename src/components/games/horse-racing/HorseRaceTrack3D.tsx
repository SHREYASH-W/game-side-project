'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

import type { Horse } from '@/lib/games/horse-racing';

const HORSE_FILES = ['bay-horse', 'friesian-horse', 'race-horse', 'war-horse', 'western-horse'];
const HORSE_URLS = HORSE_FILES.map((model) => `/models/horse-racing/${model}.glb`);

/* ------------------------------------------------------------------ */
/*  Physics constants                                                 */
/* ------------------------------------------------------------------ */

const TRACK_START_X = -5.4;   // left starting gate
const TRACK_FINISH_X = 5.1;   // finish line
const TRACK_LENGTH = TRACK_FINISH_X - TRACK_START_X; // 10.5 units

// Race timing spread (fraction of raceSeconds)
// 1st place finishes at 80% of race duration, last at 100%
const FINISH_FIRST_FRACTION = 0.80;
const FINISH_SPREAD_PER_RANK = 0.035;

// Smoothstep: smooth acceleration -> cruise -> smooth deceleration
function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

// Ease-out gallop speed curve
function gallopScale(progress: number): number {
  return 1.0 + progress * 1.8;
}

/* ------------------------------------------------------------------ */
/*  Global model cache (Drei useGLTF is already cached globally)      */
/* ------------------------------------------------------------------ */

/**
 * Per-horse physics state computed from the committed finish order.
 * The finish order is server-drawn via Plackett–Luce and sealed before
 * betting; the client only animates toward the already-known result.
 */
interface HorsePhysics {
  id: string;
  /** Normalised finish rank (1 = first). */
  rank: number;
  /** Seconds after race start when this horse crosses the line. */
  finishTime: number;
  /** Current simulated distance along track (0..1). */
  distance: number;
  /** Current simulated velocity (units/sec). */
  velocity: number;
  /** Gallop animation time scale. */
  gallopScale: number;
  /** Whether the horse has finished. */
  finished: boolean;
}

/* ------------------------------------------------------------------ */
/*  Horse runner                                                      */
/* ------------------------------------------------------------------ */

function HorseRunner({
  horse,
  lane,
  laneCount,
  raceSeconds,
  physics,
  startedAt,
}: {
  horse: Horse;
  lane: number;
  laneCount: number;
  raceSeconds: number;
  physics: HorsePhysics;
  startedAt: string | null;
}) {
  const group = useRef<THREE.Group | null>(null);
  const clock = useRef(new THREE.Clock());
  const startedRef = useRef<number | null>(null);

  const gltf = useGLTF(`/models/horse-racing/${horse.model}.glb`);
  const { actions } = useAnimations(gltf.animations, group);
  const modelRef = useRef<THREE.Object3D | null>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const gallopRef = useRef<THREE.AnimationAction | null>(null);

  // Build mesh once from shared cached GLTF.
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
      startedRef.current = null;
      group.current.position.set(-5.4, bob, 0);
      group.current.rotation.set(0, Math.PI / 2 + lean, 0);
      return;
    }

    const startedMs = new Date(startedAt).getTime();
    if (startedRef.current === null) startedRef.current = startedMs;
    const elapsed = Math.max(0, (Date.now() - startedRef.current) / 1000);

    // Physics: advance this horse toward its committed finish time.
    const timeRatio = elapsed / Math.max(physics.finishTime, 0.001);
    const clamped = Math.min(Math.max(timeRatio, 0), 1);
    const progress = smoothstep(clamped);

    // Update physics state for potential external use (leaderboard, etc.)
    physics.distance = progress;
    physics.velocity = clamped < 1 ? (TRACK_LENGTH / physics.finishTime) * 0.6 : 0;
    physics.finished = clamped >= 1;
    physics.gallopScale = gallopScale(clamped);

    const x = TRACK_START_X + progress * TRACK_LENGTH;
    group.current.position.set(x, bob, 0);
    group.current.rotation.set(0, Math.PI / 2 + lean, 0);

    // Sync gallop animation to simulated speed.
    if (gallopRef.current) {
      gallopRef.current.setEffectiveTimeScale(gallopScale(clamped));
    }
  });

  const laneZ = useMemo(
    () => ((laneCount - 1) / 2 - lane) * 0.72,
    [lane, laneCount],
  );

  return (
    <group ref={group} position={[TRACK_START_X, 0, laneZ]} scale={0.76}>
      {modelRef.current && <primitive object={modelRef.current} />}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  Track scene                                                       */
/* ------------------------------------------------------------------ */

function TrackScene({
  horses,
  finishOrder,
  startedAt,
  raceSeconds,
  onFinish,
}: {
  horses: Horse[];
  finishOrder: string[] | null;
  startedAt: string | null;
  raceSeconds: number;
  onFinish?: () => void;
}) {
  const trackDepth = Math.max(7.2, horses.length * 0.72 + 1.1);
  const [finished, setFinished] = useState(false);

  // Map horse id -> physics state. Built once from finish order.
  const physicsById = useMemo<Map<string, HorsePhysics>>(() => {
    const map = new Map<string, HorsePhysics>();
    const order = finishOrder ?? horses.map((h) => h.id);
    order.forEach((id, idx) => {
      const rank = idx + 1;
      const finishTime = raceSeconds * (FINISH_FIRST_FRACTION + (rank - 1) * FINISH_SPREAD_PER_RANK);
      map.set(id, { id, rank, finishTime, distance: 0, velocity: 0, gallopScale: 1, finished: false });
    });
    return map;
  }, [finishOrder, horses, raceSeconds]);

  // Detect when all horses have crossed the finish line.
  useEffect(() => {
    if (!startedAt) return;
    const check = () => {
      const allDone = [...physicsById.values()].every((p) => p.finished);
      if (allDone && !finished) {
        setFinished(true);
        onFinish?.();
      }
    };
    const id = setInterval(check, 100);
    return () => clearInterval(id);
  }, [startedAt, physicsById, finished, onFinish]);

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

      {/* Ground */}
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

      {/* Lanes */}
      {horses.map((horse, lane) => (
        <mesh key={`lane-${lane}`} position={[0, 0.065, ((horses.length - 1) / 2 - lane) * 0.72]}>
          <boxGeometry args={[11.85, 0.018, 0.018]} />
          <meshStandardMaterial
            color={lane % 2 === 0 ? '#947948' : '#54715c'}
            roughness={0.8}
          />
        </mesh>
      ))}

      {/* Finish line */}
      <mesh position={[TRACK_FINISH_X, 0.15, 0]}>
        <boxGeometry args={[0.04, 0.03, trackDepth - 0.45]} />
        <meshStandardMaterial color="#f1ddad" emissive="#d6b66e" emissiveIntensity={0.4} />
      </mesh>
      <mesh position={[TRACK_START_X, 0.15, 0]}>
        <boxGeometry args={[0.04, 0.03, trackDepth - 0.45]} />
        <meshStandardMaterial color="#d6b66e" />
      </mesh>

      {/* Horses */}
      {horses.map((horse, lane) => {
        const physics = physicsById.get(horse.id)!;
        const rank = rankByHorse.get(horse.id) ?? horses.length - lane;
        return (
          <group key={horse.id}>
            <HorseRunner
              horse={horse}
              lane={lane}
              laneCount={horses.length}
              raceSeconds={raceSeconds}
              physics={physics}
              startedAt={startedAt}
            />
            {/* Floating name tag above each horse */}
            <sprite
              position={[0, 0.45, ((horses.length - 1) / 2 - lane) * 0.72]}
              scale={0.5}
            >
              <spriteMaterial
                color="#ffffff"
                transparent
                opacity={0.9}
              />
            </sprite>
          </group>
        );
      })}

      <gridHelper args={[15, 30, '#4b6b56', '#294637']} position={[0, -0.025, 0]} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Full screen race viewer                                           */
/* ------------------------------------------------------------------ */

export function HorseRaceFullScreen({
  horses,
  finishOrder,
  startedAt,
  raceSeconds,
  onExit,
}: {
  horses: Horse[];
  finishOrder: string[] | null;
  startedAt: string | null;
  raceSeconds: number;
  onExit: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-[#08120e] flex flex-col"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="absolute top-4 left-4 z-10">
        <button
          onClick={onExit}
          className="rounded-xl border border-white/20 bg-black/60 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 transition"
        >
          Exit full screen
        </button>
      </div>
      <div className="relative flex-1 flex items-center justify-center">
        <Canvas
          camera={{ position: [0, 8.5, 15], fov: 45 }}
          dpr={[1, 1.5]}
          shadows
          gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        >
          <Suspense fallback={null}>
            <TrackScene
              horses={horses}
              finishOrder={finishOrder}
              startedAt={startedAt}
              raceSeconds={raceSeconds}
              onFinish={() => {}}
            />
          </Suspense>
        </Canvas>
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-none">
          <p className="text-xl font-bold text-white drop-shadow">The Gold Cup · 1,400m</p>
          <p className="text-xs text-white/70 uppercase tracking-widest">Parlamentum Racing Club</p>
        </div>
      </div>
      <div className="absolute bottom-4 left-4 right-4 flex justify-between px-6 z-10">
        <div className="flex items-center gap-2 rounded-full border border-white/20 bg-black/60 px-3 py-1.5">
          <span className="text-[10px] text-white/70 uppercase">Live</span>
          <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--danger)] animate-pulse" />
        </div>
        <button
          onClick={onExit}
          className="rounded-xl border border-white/20 bg-black/60 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 transition"
        >
          Return to betting
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Embedded track (betting view)                                     */
/* ------------------------------------------------------------------ */

export function HorseRaceTrack3D({
  horses,
  finishOrder,
  startedAt,
  raceSeconds,
  onRaceFinish,
  fullScreen,
}: {
  horses: Horse[];
  finishOrder: string[] | null;
  startedAt: string | null;
  raceSeconds: number;
  onRaceFinish?: () => void;
  fullScreen?: boolean;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[#08120e] h-full sm:h-[340px] lg:h-[390px]">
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
            onFinish={onRaceFinish}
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
