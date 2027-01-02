'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import { OrbitControls, useProgress, useGLTF } from '@react-three/drei';
import * as THREE from 'three';

import { detectLowQuality } from '@/components/games/three-utils';
import { SceneErrorBoundary } from '@/components/games/Scene3DHelpers';

const PLANE_URL = '/models/aviator/aerobatic-plane.glb';
useGLTF.preload(PLANE_URL);

type RoundStatus = 'BETTING' | 'RUNNING' | 'CRASHED';

interface Flightline3DProps {
  multiplier: number; // client-interpolated display multiplier (1 -> max)
  maxMultiplier: number;
  status: RoundStatus;
  crashPoint: number | null;
  lowQuality?: boolean;
}

interface Flightline3DSceneProps extends Flightline3DProps {}

// ---------------------------------------------------------------------------
// Skybox: gradient sky + fog + sun (procedural, no external textures)
// ---------------------------------------------------------------------------

function Sky() {
  return (
    <>
      <color attach="background" args={['#071026']} />
      <fog attach="fog" args={['#071026', 45, 260]} />
      <ambientLight intensity={0.3} />
      <directionalLight position={[4, 7, -3]} intensity={1.1} color="#ffe08a" castShadow={false} />
      <directionalLight position={[-4, 3, 4]} intensity={0.45} color="#7fb3ff" />
    </>
  );
}

// ---------------------------------------------------------------------------
// Simple billboard-style cloud
// ---------------------------------------------------------------------------

function Cloud({ x, y, z, scale = 1 }: { x: number; y: number; z: number; scale?: number }) {
  return (
    <group position={[x, y, z]} scale={[scale, scale, scale]}>
      <mesh>
        <sphereGeometry args={[1.2, 12, 12]} />
        <meshStandardMaterial color="#eef4fa" roughness={0.95} transparent opacity={0.85} />
      </mesh>
      <mesh position={[0.55, 0, 0]}>
        <sphereGeometry args={[1, 12, 12]} />
        <meshStandardMaterial color="#eef4fa" roughness={0.95} transparent opacity={0.8} />
      </mesh>
      <mesh position={[-0.55, 0.3, 0]}>
        <sphereGeometry args={[0.9, 12, 12]} />
        <meshStandardMaterial color="#eef4fa" roughness={0.95} transparent opacity={0.75} />
      </mesh>
    </group>
  );
}

function Clouds() {
  return (
    <>
      {[...Array(20)].map((_, i) => {
        const r = (i * 137.5) / 120;
        const scale = 0.7 + (i % 5) * 0.28;
        return (
          <Cloud
            key={i}
            x={Math.cos(r) * 55}
            y={7 + Math.sin(r) * 5}
            z={Math.sin(r * 0.6) * 45 - 18}
            scale={scale}
          />
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------------
// Ground horizon line (distant runway strip)
// ---------------------------------------------------------------------------

function Horizon() {
  return (
    <group>
      <mesh position={[0, 0.02, -12]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[90, 40]} />
        <meshStandardMaterial color="#0a152b" roughness={0.9} metalness={0} />
      </mesh>
      {/* faint runway center line */}
      <mesh position={[0, 0.021, -12]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.06, 64]} />
        <meshStandardMaterial color="#ffffff" transparent opacity={0.35} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Smoke trail behind the plane
// ---------------------------------------------------------------------------

function SmokeTrail({ points }: { points: THREE.Vector3[] }) {
  const lineRef = useRef<THREE.Line | null>(null);
  useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    const material = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 });
    lineRef.current = new THREE.Line(geometry, material);
  }, []);
  useFrame(() => {
    const line = lineRef.current;
    if (!line || points.length < 2) return;
    const geometry = line.geometry as THREE.BufferGeometry;
    const positions = new Float32Array(points.flatMap((p) => [p.x, p.y, p.z]));
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.attributes.position.needsUpdate = true;
  });
  return <primitive object={lineRef.current as THREE.Line} />;
}

// ---------------------------------------------------------------------------
// Explosion particles played at the crash location
// ---------------------------------------------------------------------------

function Explosion() {
  const ref = useRef<THREE.Group>(null);
  const startedRef = useRef<number | null>(null);
  useFrame((state, delta) => {
    if (!ref.current) return;
    if (startedRef.current === null) startedRef.current = state.clock.elapsedTime;
    const t = state.clock.elapsedTime - startedRef.current;
    ref.current.children.forEach((child) => {
      const mesh = child as THREE.Mesh;
      const material = mesh.material as THREE.Material;
      mesh.position.addScaledVector((mesh.userData as { v: THREE.Vector3 }).v, delta);
      mesh.position.y += delta * 1.2; // drift up
      mesh.rotation.x += delta;
      mesh.rotation.y += delta;
      material.opacity -= delta * 0.9;
      if (material.opacity <= 0) mesh.visible = false;
    });
  });
  return (
    <group ref={ref}>
      {[...Array(14)].map((_, i) => {
        const v = new THREE.Vector3(
          (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 4
        );
        return (
          <mesh key={i} userData={{ v }}>
            <icosahedronGeometry args={[0.12, 1]} />
            <meshStandardMaterial color="#ffb700" emissive="#ff4500" emissiveIntensity={1.5} />
          </mesh>
        );
      })}
    </group>
  );
}

// ---------------------------------------------------------------------------
// The acrobatic plane model with spinning propeller + flight animation
// ---------------------------------------------------------------------------

function Plane({ multiplier, maxMultiplier, status, crashPoint }: { multiplier: number; maxMultiplier: number; status: RoundStatus; crashPoint: number | null }) {
  const gltf = useGLTF(PLANE_URL);
  const planeRef = useRef<THREE.Group>(null);
  const propRef = useRef<THREE.Mesh | null>(null);
  const smokePoints = useRef<THREE.Vector3[]>([]);
  const lastSmokeTime = useRef(0);

  // Locate the propeller child node so we can spin it independently.
  useEffect(() => {
    const prop = (gltf.scene.children.find((n) => n.name === 'Propeller') ?? gltf.scene) as THREE.Mesh;
    propRef.current = prop;
  }, [gltf.scene]);

  // Flight progress from multiplier (logarithmic to match exponential curve).
  const progress = useMemo(() => {
    if (status === 'CRASHED') return 1;
    return Math.min(1, Math.max(0, Math.log(Math.max(1, multiplier)) / Math.log(Math.max(2, maxMultiplier))));
  }, [status, multiplier, maxMultiplier]);

  useFrame((state, delta) => {
    if (!planeRef.current) return;
    const time = state.clock.elapsedTime;

    // Spin the propeller whenever the engine is on.
    if (propRef.current && (status === 'RUNNING' || status === 'CRASHED')) {
      propRef.current.rotation.x += delta * 16;
    }

    if (status === 'RUNNING' || status === 'CRASHED') {
      const t = progress;
      // Curve: take off low-left, climb exponentially to upper-right.
      const x = -13 + t * 26;
      const y = -2.2 + t * t * 11.5;
      const z = -t * 3.5;
      planeRef.current.position.set(x, y, z);

      // Pitch nose up as we climb; slight acrobatic roll.
      const climb = t * 0.6;
      planeRef.current.rotation.set(-0.15 - climb, Math.sin(time * 1.8) * 0.12, Math.sin(time * 3.2) * 0.08);

      // Record smoke trail while flying.
      if (status === 'RUNNING' && time - lastSmokeTime.current > 0.05) {
        lastSmokeTime.current = time;
        smokePoints.current.push(planeRef.current.position.clone());
        if (smokePoints.current.length > 40) smokePoints.current.shift();
      }
    }

    if (status === 'CRASHED') {
      // Nosedive after crash.
      planeRef.current.rotation.x += delta * 0.9;
      planeRef.current.position.y -= delta * 2.4;
      planeRef.current.position.z += delta * 1.2;
    }
  });

  return (
    <group ref={planeRef}>
      <primitive object={gltf.scene} scale={0.018} />
      {status === 'RUNNING' && smokePoints.current.length > 1 && <SmokeTrail points={smokePoints.current} />}
      {status === 'CRASHED' && <Explosion />}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Scene contents
// ---------------------------------------------------------------------------

function SceneContents({ multiplier, maxMultiplier, status, crashPoint, lowQuality }: Flightline3DSceneProps) {
  return (
    <>
      <Sky />
      <Horizon />
      <Clouds />
      <Plane multiplier={multiplier} maxMultiplier={maxMultiplier} status={status} crashPoint={crashPoint} />

      <OrbitControls
        makeDefault
        target={[0, 1, -8]}
        enablePan={false}
        enableDamping
        dampingFactor={0.1}
        rotateSpeed={0.4}
        zoomSpeed={0.6}
        minDistance={14}
        maxDistance={42}
        minPolarAngle={0.35}
        maxPolarAngle={1.35}
        minAzimuthAngle={-1.1}
        maxAzimuthAngle={1.1}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Public component
// ---------------------------------------------------------------------------

export function Flightline3DScene({
  multiplier,
  maxMultiplier,
  status,
  crashPoint,
  lowQuality = false,
}: Flightline3DProps) {
  const [quality] = useState(() => lowQuality ?? detectLowQuality());
  const { active, progress } = useProgress();
  const showLoader = active && progress < 100;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#071026]">
      <SceneErrorBoundary onError={() => {}}>
        <Canvas
          shadows={quality ? false : 'soft'}
          dpr={quality ? [1, 1.25] : [1, 1.75]}
          camera={{ fov: 40, near: 0.1, far: 200, position: [0, 2, 18] }}
          gl={{
            antialias: !quality,
            alpha: false,
            powerPreference: 'high-performance',
          }}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.1;
          }}
          style={{ touchAction: 'none' }}
        >
          <Suspense fallback={null}>
            <SceneContents
              multiplier={multiplier}
              maxMultiplier={maxMultiplier}
              status={status}
              crashPoint={crashPoint}
              lowQuality={quality}
            />
          </Suspense>
        </Canvas>
      </SceneErrorBoundary>

      {showLoader && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/60 backdrop-blur-[2px]">
          <div className="flex items-center gap-3 rounded-full border border-gold/30 bg-black/70 px-5 py-2.5 text-sm font-medium text-gold shadow-xl">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
            Preparing the runway�?� {Math.round(progress)}%
          </div>
        </div>
      )}
    </div>
  );
}

export default Flightline3DScene;
