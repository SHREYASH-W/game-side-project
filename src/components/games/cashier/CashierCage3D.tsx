'use client';

import { Suspense, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { useProgress, useGLTF } from '@react-three/drei';
import * as THREE from 'three';

import { detectLowQuality } from '@/components/games/three-utils';
import { SceneErrorBoundary } from '@/components/games/Scene3DHelpers';

const CAGE_URL = '/models/casino/cashier-cage.glb';
useGLTF.preload(CAGE_URL);

interface CashierCage3DProps {
  lowQuality?: boolean;
}

interface CashierCage3DSceneProps extends CashierCage3DProps {}

// ---------------------------------------------------------------------------
// Procedural casino chips stacked on the counter
// ---------------------------------------------------------------------------

const CHIP_DENOMS = [1, 5, 10, 25, 100, 500, 1000];
const CHIP_COLORS: number[] = [
  0xffffff, // white  1
  0xe74c3c, // red    5
  0xf1c40f, // yellow 10
  0x2ecc71, // green  25
  0x3498db, // blue   100
  0x9b59b6, // purple 500
  0x000000, // black  1000
];

function hashChip(seed: number, i: number): number {
  let h = 2166136261 ^ i ^ seed;
  for (let k = 0; k < 4; k++) {
    h ^= (seed >> (k * 8)) & 0xff;
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function ChipStack({
  x,
  z,
  count,
  seed,
  height = 0,
}: {
  x: number;
  z: number;
  count: number;
  seed: number;
  height?: number;
}) {
  return (
    <group position={[x, height, z]}>
      {CHIP_DENOMS.map((denom, i) => {
        const n = Math.floor((count / denom) % 8) + 1;
        return (
          <group key={denom} position={[0, 0.006 * n * (i + 1), 0]}>
            {[...Array(n)].map((_, j) => (
              <mesh key={j} position={[0, 0.006 * j, 0]}>
                <cylinderGeometry args={[0.26, 0.012, 32]} />
                <meshStandardMaterial
                  color={CHIP_COLORS[i]}
                  roughness={0.4}
                  metalness={0.6}
                />
              </mesh>
            ))}
          </group>
        );
      })}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Cage model (normalised to a visible counter height)
// ---------------------------------------------------------------------------

function CageModel() {
  const gltf = useGLTF(CAGE_URL);
  const prepared = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = box.getSize(new THREE.Vector3());
    const scale = 1 / Math.max(size.x, size.y, size.z);
    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
    });
    return { clone, scale, size };
  }, [gltf]);

  return (
    <group scale={[prepared.scale, prepared.scale, prepared.scale]}>
      <primitive object={prepared.clone} />
    </group>
  );
}

// ---------------------------------------------------------------------------
// Scene contents
// ---------------------------------------------------------------------------

function SceneContents({ lowQuality }: CashierCage3DSceneProps) {
  const cageRef = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (cageRef.current) {
      cageRef.current.rotation.y += delta * 0.06;
      cageRef.current.position.y = Math.sin(state.clock.elapsedTime * 0.7) * 0.015;
    }
  });

  const stacks = useMemo(() => [
    { x: -0.9, z: 0.55, count: 3, seed: 11 },
    { x: -0.3, z: 0.7, count: 5, seed: 22 },
    { x: 0.3, z: 0.55, count: 8, seed: 33 },
    { x: 0.9, z: 0.7, count: 12, seed: 44 },
    { x: -1.1, z: -0.4, count: 6, seed: 55 },
    { x: 1.1, z: -0.4, count: 9, seed: 66 },
  ], []);

  return (
    <>
      <color attach="background" args={['#141018']} />
      <fog attach="fog" args={['#141018', 4, 14]} />

      <ambientLight intensity={0.5} />
      <directionalLight
        position={[4, 6, -4]}
        intensity={1.9}
        color="#ffe0a0"
        castShadow={!lowQuality}
        shadow-mapSize-width={lowQuality ? 512 : 1024}
        shadow-mapSize-height={lowQuality ? 512 : 1024}
        shadow-camera-left={-4}
        shadow-camera-right={4}
        shadow-camera-top={4}
        shadow-camera-bottom={-4}
        shadow-camera-near={0.5}
        shadow-camera-far={16}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-4, 3, 4]} intensity={0.7} color="#a0c0ff" />

      <group ref={cageRef} position={[0, 0, 0]}>
        <CageModel />
      </group>

      {stacks.map((s, i) => (
        <ChipStack key={i} {...s} />
      ))}

      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[2.6, 2.6, 0.18, 48]} />
        <meshStandardMaterial color="#1a141e" roughness={0.9} metalness={0} />
      </mesh>
    </>
  );
}

// ---------------------------------------------------------------------------
// Public component
// ---------------------------------------------------------------------------

export function CashierCage3DScene(props: CashierCage3DProps) {
  const [quality] = useState(() => props.lowQuality ?? detectLowQuality());
  const { active, progress } = useProgress();
  const showLoader = active && progress < 100;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#141018]">
      <SceneErrorBoundary onError={() => {}}>
        <Canvas
          shadows={quality ? false : 'soft'}
          dpr={quality ? [1, 1.25] : [1, 1.75]}
          camera={{ fov: 42, near: 0.1, far: 40, position: [0, 1.6, 5] }}
          gl={{ antialias: !quality, alpha: false, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.1;
          }}
          style={{ touchAction: 'none' }}
        >
          <Suspense fallback={null}>
            <SceneContents lowQuality={quality} />
          </Suspense>
        </Canvas>
      </SceneErrorBoundary>

      {showLoader && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/60 backdrop-blur-[2px]">
          <div className="flex items-center gap-3 rounded-full border border-gold/30 bg-black/70 px-5 py-2.5 text-sm font-medium text-gold shadow-xl">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
            Preparing the cashier cage... {Math.round(progress)}%
          </div>
        </div>
      )}
    </div>
  );
}

export default CashierCage3DScene;
