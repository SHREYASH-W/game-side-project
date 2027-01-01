'use client';

import { Component, Suspense, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line, useGLTF } from '@react-three/drei';
import * as THREE from 'three';

// Source: assets/aerobatic-plane.glb (served from public/models/planes/).
// Aerobatic Plane by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0.
export const AEROBATIC_PLANE_URL = '/models/planes/aerobatic-plane.glb';

useGLTF.preload(AEROBATIC_PLANE_URL);

const PLANE_SCALE = 0.035;
const HALF_HEIGHT = 0.55;

/** Mirrors the SVG curve's cubic Bezier so the 3D aircraft stays on the path. */
function curvePoint(progress: number, halfWidth: number) {
  const p = Math.min(1, Math.max(0, progress));
  const x = 28 + 640 * p;
  const y = 235 - 178 * p;
  const c2x = Math.max(200, x - 160);
  const c2y = Math.max(65, y + 55);
  const u = 1 - p;
  const bx = u * u * u * 28 + 3 * u * u * p * 200 + 3 * u * p * p * c2x + p * p * p * x;
  const by = u * u * u * 235 + 3 * u * u * p * 232 + 3 * u * p * p * c2y + p * p * p * y;
  return new THREE.Vector3(
    (bx / 700 - 0.5) * 2 * halfWidth,
    (0.5 - by / 270) * 2 * HALF_HEIGHT,
    0.12,
  );
}

function Plane({
  progress,
  crashed,
  halfWidth,
}: {
  progress: number;
  crashed: boolean;
  halfWidth: number;
}) {
  const gltf = useGLTF(AEROBATIC_PLANE_URL);
  const group = useRef<THREE.Group>(null);

  const model = useMemo(() => {
    const root = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(root);
    const center = box.getCenter(new THREE.Vector3());
    root.position.sub(center);
    return root;
  }, [gltf]);

  const targetPosition = useMemo(() => curvePoint(progress, halfWidth), [progress, halfWidth]);
  const targetAngle = useMemo(() => {
    const before = curvePoint(Math.max(0, progress - 0.01), halfWidth);
    const after = curvePoint(Math.min(1, progress + 0.01), halfWidth);
    return Math.atan2(after.y - before.y, after.x - before.x);
  }, [progress, halfWidth]);

  const currentPosition = useRef(targetPosition.clone());
  const currentAngle = useRef(targetAngle);

  useFrame((_, delta) => {
    const smoothing = 1 - Math.exp(-delta * 12);
    currentPosition.current.lerp(targetPosition, smoothing);
    currentAngle.current += (targetAngle - currentAngle.current) * smoothing;

    if (group.current) {
      group.current.position.copy(currentPosition.current);
      group.current.rotation.z = currentAngle.current + (crashed ? Math.sin(performance.now() / 140) * 0.035 : 0);
    }
  });

  return (
    <group ref={group} position={curvePoint(0, halfWidth)}>
      <group rotation={[0, Math.PI / 2, 0]}>
        <primitive object={model} scale={PLANE_SCALE} />
      </group>
    </group>
  );
}

function FlightScene({ progress, crashed }: { progress: number; crashed: boolean }) {
  const { camera, size } = useThree();

  useLayoutEffect(() => {
    if (!(camera instanceof THREE.OrthographicCamera)) return;
    const aspect = size.width / Math.max(size.height, 1);
    const halfWidth = Math.max(HALF_HEIGHT * aspect, 1.1);
    camera.left = -halfWidth;
    camera.right = halfWidth;
    camera.top = HALF_HEIGHT;
    camera.bottom = -HALF_HEIGHT;
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);

  const halfWidth = Math.max(HALF_HEIGHT * (size.width / Math.max(size.height, 1)), 1.1);

  const curve = useMemo(
    () => Array.from({ length: 33 }, (_, index) => {
      const point = curvePoint(index / 32, halfWidth);
      return new THREE.Vector3(point.x, point.y, 0);
    }),
    [halfWidth],
  );

  return (
    <>
      <ambientLight intensity={1.7} />
      <directionalLight position={[3, 4, 2]} intensity={2.6} />
      <directionalLight position={[-3, 1, -2]} intensity={1.1} color="#9fc2ff" />
      <Line points={curve} color="#f5c451" lineWidth={2} />
      <Plane progress={progress} crashed={crashed} halfWidth={halfWidth} />
    </>
  );
}

class PlaneErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('[flightline] 3D plane failed to load:', error);
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

export function FlightlinePlane3D({
  progress,
  crashed,
}: {
  progress: number;
  crashed: boolean;
}) {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <PlaneErrorBoundary>
        <Canvas
          orthographic
          dpr={[1, 1.5]}
          gl={{ alpha: true, antialias: true }}
          camera={{ position: [0, 0, 5], zoom: 1, near: 0.1, far: 100 }}
          style={{ position: 'absolute', inset: 0 }}
        >
          <Suspense fallback={null}>
            <FlightScene progress={progress} crashed={crashed} />
          </Suspense>
        </Canvas>
      </PlaneErrorBoundary>
    </div>
  );
}