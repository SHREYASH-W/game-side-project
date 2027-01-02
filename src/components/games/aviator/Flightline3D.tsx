'use client';

import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { useProgress, useGLTF } from '@react-three/drei';
import * as THREE from 'three';

import { detectLowQuality } from '@/components/games/three-utils';
import { SceneErrorBoundary } from '@/components/games/Scene3DHelpers';

const PLANE_URL = '/models/aviator/aerobatic-plane.glb';
useGLTF.preload(PLANE_URL);

type RoundStatus = 'BETTING' | 'RUNNING' | 'CRASHED';

interface Flightline3DProps {
  multiplier: number;
  maxMultiplier: number;
  status: RoundStatus;
  crashPoint: number | null;
  lowQuality?: boolean;
}

// ---------------------------------------------------------------------------
// Flight path geometry (shared by the plane, trail and explosion position)
// ---------------------------------------------------------------------------

const PATH_X0 = -11;
const PATH_X1 = 11;
const PATH_Y0 = -1.6;
const PATH_Y1 = 9.2;

function pathPos(t: number, target: THREE.Vector3): THREE.Vector3 {
  const clamped = Math.min(1, Math.max(0, t));
  target.set(
    PATH_X0 + (PATH_X1 - PATH_X0) * clamped,
    PATH_Y0 + Math.pow(clamped, 1.6) * (PATH_Y1 - PATH_Y0),
    -2 - 6 * clamped,
  );
  return target;
}

function progressFromMultiplier(multiplier: number, maxMultiplier: number): number {
  // Map against a 50x reference (not the 1000x cap) so the plane visibly
  // traverses the screen during typical rounds; it parks at the top-right
  // corner only on the rare flights beyond 50x.
  const reference = Math.max(2, Math.min(maxMultiplier, 50));
  return Math.min(1, Math.max(0, Math.log(Math.max(1, multiplier)) / Math.log(reference)));
}

// Deterministic pseudo-random in [0, 1) so cloud/star layout is stable.
function rand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// ---------------------------------------------------------------------------
// Error boundary for the GLB model (falls back to a procedural plane)
// ---------------------------------------------------------------------------

class ModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('Aerobatic plane model failed to load, using fallback:', error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

// ---------------------------------------------------------------------------
// Sky, stars, moon and distant clouds (all procedural)
// ---------------------------------------------------------------------------

function Stars() {
  const points = useMemo(() => {
    const count = 160;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = -110 + rand(i + 1) * 220;
      positions[i * 3 + 1] = 6 + rand(i + 101) * 70;
      positions[i * 3 + 2] = -70 - rand(i + 201) * 60;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({ color: 0xcfd9ee, size: 0.55, transparent: true, opacity: 0.8 });
    const obj = new THREE.Points(geometry, material);
    obj.frustumCulled = false;
    return obj;
  }, []);
  return <primitive object={points} />;
}

function Moon() {
  return (
    <group position={[-24, 16, -95]}>
      <mesh>
        <sphereGeometry args={[3, 24, 24]} />
        <meshBasicMaterial color="#f3e9cf" />
      </mesh>
    </group>
  );
}

function CloudShape({ x, y, z, scale, opacity }: { x: number; y: number; z: number; scale: number; opacity: number }) {
  return (
    <group position={[x, y, z]} scale={[scale * 1.45, scale * 0.82, scale]}>
      <mesh>
        <sphereGeometry args={[1, 14, 14]} />
        <meshStandardMaterial color="#c9d6e8" emissive="#8fa5c0" emissiveIntensity={0.35} roughness={1} transparent opacity={opacity} depthWrite={false} />
      </mesh>
      <mesh position={[0.65, 0.22, 0]} scale={[0.8, 0.8, 0.8]}>
        <sphereGeometry args={[1, 14, 14]} />
        <meshStandardMaterial color="#c9d6e8" emissive="#8fa5c0" emissiveIntensity={0.35} roughness={1} transparent opacity={opacity} depthWrite={false} />
      </mesh>
      <mesh position={[-0.65, -0.08, 0]} scale={[0.75, 0.75, 0.75]}>
        <sphereGeometry args={[1, 14, 14]} />
        <meshStandardMaterial color="#c9d6e8" emissive="#8fa5c0" emissiveIntensity={0.35} roughness={1} transparent opacity={opacity} depthWrite={false} />
      </mesh>
      <mesh position={[0.05, 0.42, 0]} scale={[0.65, 0.65, 0.65]}>
        <sphereGeometry args={[1, 14, 14]} />
        <meshStandardMaterial color="#c9d6e8" emissive="#8fa5c0" emissiveIntensity={0.35} roughness={1} transparent opacity={opacity} depthWrite={false} />
      </mesh>
    </group>
  );
}

function Clouds() {
  const clouds = useMemo(
    () =>
      [...Array(18)].map((_, i) => ({
        x: -85 + rand(i + 1) * 170,
        y: -1 + rand(i + 51) * 22,
        z: -55 - rand(i + 151) * 45,
        scale: 2.2 + rand(i + 71) * 3.2,
        opacity: 0.4 + rand(i + 91) * 0.2,
      })),
    [],
  );
  return (
    <>
      {clouds.map((c, i) => (
        <CloudShape key={i} {...c} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Ground and runway far below the flight path
// ---------------------------------------------------------------------------

function Ground() {
  const edgeLights = useMemo(() => {
    const lights: Array<[number, number, number]> = [];
    for (let x = -18; x <= 18; x += 3) {
      lights.push([x, -3.1, -3.8]);
      lights.push([x, -3.1, -0.2]);
    }
    return lights;
  }, []);
  return (
    <group>
      <mesh position={[0, -3.4, -90]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[320, 260]} />
        <meshBasicMaterial color="#0a1424" />
      </mesh>
      {/* Runway strip along the take-off line */}
      <mesh position={[0, -3.38, -2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[64, 3.4]} />
        <meshBasicMaterial color="#182a42" />
      </mesh>
      {/* Runway centreline dashes */}
      {[...Array(9)].map((_, i) => (
        <mesh key={i} position={[-16 + i * 4, -3.36, -2]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[2, 0.18]} />
          <meshBasicMaterial color="#e8eef7" transparent opacity={0.55} />
        </mesh>
      ))}
      {edgeLights.map((pos, i) => (
        <mesh key={i} position={pos}>
          <sphereGeometry args={[0.09, 8, 8]} />
          <meshBasicMaterial color="#ffd97a" />
        </mesh>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Faint gold flight-path curve tracing the route to the top-right
// ---------------------------------------------------------------------------

function FlightPathLine() {
  const line = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i <= 48; i++) pts.push(pathPos(i / 48, v).clone());
    const geometry = new THREE.BufferGeometry().setFromPoints(pts);
    const material = new THREE.LineBasicMaterial({ color: 0xc9a227, transparent: true, opacity: 0.3 });
    const obj = new THREE.Line(geometry, material);
    obj.frustumCulled = false;
    return obj;
  }, []);
  return <primitive object={line} />;
}

// ---------------------------------------------------------------------------
// Explosion burst shown at the crash point
// ---------------------------------------------------------------------------

function Explosion({ position }: { position: THREE.Vector3 }) {
  const groupRef = useRef<THREE.Group>(null);
  const startedRef = useRef<number | null>(null);
  const particles = useMemo(
    () =>
      [...Array(18)].map((_, i) => {
        const angle = i * 2.39996; // golden-angle spread
        const speed = 1.6 + rand(i + 301) * 2.8;
        return {
          velocity: new THREE.Vector3(Math.cos(angle) * speed, Math.sin(angle) * speed * 0.7 + 1.2, (rand(i + 401) - 0.5) * 2),
          size: 0.1 + rand(i + 501) * 0.12,
        };
      }),
    [],
  );

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;
    if (startedRef.current === null) startedRef.current = state.clock.elapsedTime;
    const elapsed = state.clock.elapsedTime - startedRef.current;
    if (elapsed > 1.6) {
      group.visible = false;
      return;
    }
    group.children.forEach((child, i) => {
      const mesh = child as THREE.Mesh;
      mesh.position.addScaledVector(particles[i].velocity, delta);
      mesh.position.y += delta * 0.8;
      mesh.rotation.x += delta * 3;
      mesh.rotation.y += delta * 2;
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.opacity = Math.max(0, 1 - elapsed * 0.75);
      const s = Math.max(0.2, 1 - elapsed * 0.5);
      mesh.scale.setScalar(s);
    });
  });

  return (
    <group ref={groupRef} position={position.toArray()}>
      {particles.map((p, i) => (
        <mesh key={i}>
          <icosahedronGeometry args={[p.size, 1]} />
          <meshStandardMaterial color="#ffb700" emissive="#ff4500" emissiveIntensity={1.6} transparent opacity={1} />
        </mesh>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// The acrobatic plane GLB, centred and scaled to a visible size
// ---------------------------------------------------------------------------

const TARGET_WINGSPAN = 6.8;

function PlaneModel({ propRef }: { propRef: { current: THREE.Object3D | null } }) {
  const gltf = useGLTF(PLANE_URL);
  const prepared = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = false;
        mesh.receiveShadow = false;
      }
    });
    const scale = size.x > 0 ? TARGET_WINGSPAN / size.x : 1;
    return { clone, offset: center.multiplyScalar(-1).toArray() as [number, number, number], scale };
  }, [gltf]);

  useEffect(() => {
    let prop: THREE.Object3D | null = null;
    prepared.clone.traverse((obj) => {
      if (!prop && obj.name === 'Propeller') prop = obj;
    });
    propRef.current = prop;
    return () => {
      if (propRef.current) propRef.current.rotation.set(0, 0, 0);
      propRef.current = null;
    };
  }, [prepared, propRef]);

  return (
    <group scale={prepared.scale}>
      <group position={prepared.offset}>
        <primitive object={prepared.clone} />
      </group>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Simple procedural plane used only if the GLB fails to load
// ---------------------------------------------------------------------------

function ProceduralPlane() {
  return (
    <group>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <capsuleGeometry args={[0.42, 2.6, 6, 12]} />
        <meshStandardMaterial color="#e8e2d2" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[0.2, 0, 0]}>
        <boxGeometry args={[0.8, 0.09, 3.4]} />
        <meshStandardMaterial color="#b3202c" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[-1.7, 0.15, 0]}>
        <boxGeometry args={[0.5, 0.08, 1.5]} />
        <meshStandardMaterial color="#b3202c" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[-1.7, 0.5, 0]}>
        <boxGeometry args={[0.55, 0.9, 0.08]} />
        <meshStandardMaterial color="#b3202c" roughness={0.4} metalness={0.2} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Animated flight: positions the plane along the exponential curve, spins
// the propeller, records the smoke trail and plays the crash nosedive.
// ---------------------------------------------------------------------------

const TRAIL_MAX = 70;

function Flight({ multiplier, maxMultiplier, status, crashPoint }: Flightline3DProps) {
  const planeRef = useRef<THREE.Group>(null);
  const propRef = useRef<THREE.Object3D | null>(null);
  const diveRef = useRef(0);
  const lastSmokeRef = useRef(0);
  const trailCountRef = useRef(0);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  const trailLine = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_MAX * 3), 3));
    geometry.setDrawRange(0, 0);
    const material = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 });
    const line = new THREE.Line(geometry, material);
    line.frustumCulled = false;
    return line;
  }, []);

  const clearTrail = () => {
    trailCountRef.current = 0;
    trailLine.geometry.setDrawRange(0, 0);
  };

  useFrame((state, delta) => {
    const group = planeRef.current;
    if (!group) return;
    const time = state.clock.elapsedTime;

    let t: number;
    if (status === 'CRASHED') {
      t = progressFromMultiplier(crashPoint ?? multiplier, maxMultiplier);
    } else if (status === 'RUNNING') {
      t = progressFromMultiplier(multiplier, maxMultiplier);
    } else {
      t = 0;
      diveRef.current = 0;
      clearTrail();
    }

    pathPos(t, tmp);
    if (status === 'BETTING') tmp.y = PATH_Y0 - 0.4;

    if (status === 'CRASHED') {
      diveRef.current = Math.min(1, diveRef.current + delta * 1.1);
    } else {
      diveRef.current = 0;
    }
    const dive = diveRef.current;
    tmp.y -= dive * 2.6;
    tmp.x += dive * 1.2;
    if (status === 'BETTING') tmp.y += Math.sin(time * 2.1) * 0.03;
    group.position.copy(tmp);

    // Yaw to face along +X (model nose is +Z), pitch up with the climb,
    // pitch hard down during the crash nosedive, gentle acrobatic roll.
    group.rotation.order = 'YXZ';
    const climbPitch = status === 'RUNNING' ? 0.12 + t * 0.55 : 0.08;
    group.rotation.set(-climbPitch + dive * 1.15, 1.22 + Math.sin(time * 1.6) * 0.05, Math.sin(time * 2.3) * 0.07 - t * 0.1);

    // Spin the propeller (disc faces +Z in model space).
    if (propRef.current) {
      const speed = status === 'BETTING' ? 5 : 30;
      propRef.current.rotation.z -= delta * speed;
    }

    // Record the smoke trail while flying.
    if (status === 'RUNNING' && time - lastSmokeRef.current > 0.06) {
      lastSmokeRef.current = time;
      const attr = trailLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      if (trailCountRef.current >= TRAIL_MAX) {
        arr.copyWithin(0, 3);
        trailCountRef.current = TRAIL_MAX - 1;
      }
      const idx = trailCountRef.current * 3;
      arr[idx] = tmp.x;
      arr[idx + 1] = tmp.y;
      arr[idx + 2] = tmp.z;
      trailCountRef.current += 1;
      trailLine.geometry.setDrawRange(0, trailCountRef.current);
      attr.needsUpdate = true;
    }
  });

  const crashPos = useMemo(() => {
    const v = new THREE.Vector3();
    if (status !== 'CRASHED') return v;
    return pathPos(progressFromMultiplier(crashPoint ?? multiplier, maxMultiplier), v);
  }, [status, crashPoint, multiplier, maxMultiplier]);

  return (
    <group>
      <group ref={planeRef}>
        <ModelBoundary fallback={<ProceduralPlane />}>
          <Suspense fallback={<ProceduralPlane />}>
            <PlaneModel propRef={propRef} />
          </Suspense>
        </ModelBoundary>
      </group>
      <primitive object={trailLine} />
      <FlightPathLine />
      {status === 'CRASHED' && <Explosion position={crashPos} />}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Cinematic fixed camera with a gentle sway (no orbit controls to lose)
// ---------------------------------------------------------------------------

function CameraRig() {
  useFrame((state) => {
    const camera = state.camera;
    camera.position.x = Math.sin(state.clock.elapsedTime * 0.22) * 0.5;
    camera.position.y = 4.4 + Math.sin(state.clock.elapsedTime * 0.3) * 0.25;
    camera.position.z = 26;
    camera.lookAt(0, 2.8, -6);
  });
  return null;
}

// ---------------------------------------------------------------------------
// Scene contents
// ---------------------------------------------------------------------------

function SceneContents(props: Flightline3DProps) {
  return (
    <>
      <color attach="background" args={['#071026']} />
      <fog attach="fog" args={['#071026', 60, 210]} />

      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#bcd2f0', '#1c1408', 0.5]} />
      <directionalLight position={[7, 11, 9]} intensity={1.7} color="#ffe3ae" />
      <directionalLight position={[-8, 4, -6]} intensity={0.7} color="#7fb3ff" />

      <Stars />
      <Moon />
      <Clouds />
      <Ground />
      <Flight {...props} />
      <CameraRig />
    </>
  );
}

// ---------------------------------------------------------------------------
// Public component
// ---------------------------------------------------------------------------

export function Flightline3DScene(props: Flightline3DProps) {
  const [quality] = useState(() => props.lowQuality ?? detectLowQuality());
  const { active, progress } = useProgress();
  const showLoader = active && progress < 100;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#071026]">
      <SceneErrorBoundary onError={() => {}}>
        <Canvas
          shadows={false}
          dpr={quality ? [1, 1.25] : [1, 1.75]}
          camera={{ fov: 42, near: 0.1, far: 400, position: [0, 4.4, 26] }}
          gl={{ antialias: !quality, alpha: false, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.1;
          }}
          style={{ touchAction: 'none' }}
        >
          <Suspense fallback={null}>
            <SceneContents {...props} />
          </Suspense>
        </Canvas>
      </SceneErrorBoundary>

      {showLoader && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/60 backdrop-blur-[2px]">
          <div className="flex items-center gap-3 rounded-full border border-gold/30 bg-black/70 px-5 py-2.5 text-sm font-medium text-gold shadow-xl">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
            Preparing the runway... {Math.round(progress)}%
          </div>
        </div>
      )}
    </div>
  );
}

export default Flightline3DScene;
