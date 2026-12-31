'use client';

import React, { Component, useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { Environment, Lightformer, useProgress } from '@react-three/drei';
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Camera framing — keeps the play area in view on every aspect ratio
// ---------------------------------------------------------------------------

export interface CameraRig3DProps {
  target: [number, number, number];
  /** Half of the horizontal extent that must stay visible at the target. */
  halfWidth: number;
  /** Half of the vertical extent that must stay visible at the target. */
  halfHeight: number;
  /** Camera elevation above the horizon, in degrees. */
  elevation?: number;
  fov?: number;
}

export function CameraRig3D({
  target,
  halfWidth,
  halfHeight,
  elevation = 46,
  fov = 36,
}: CameraRig3DProps) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(size.height, 1);
  const [tx, ty, tz] = target;

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const halfTan = Math.tan((fov * Math.PI) / 360);
    const elev = (elevation * Math.PI) / 180;
    const distForWidth = halfWidth / (halfTan * Math.max(aspect, 0.45));
    const distForHeight = halfHeight / halfTan;
    const dist = Math.max(distForWidth, distForHeight);
    cam.fov = fov;
    cam.aspect = aspect;
    cam.position.set(
      tx,
      ty + Math.sin(elev) * dist,
      tz + Math.cos(elev) * dist,
    );
    cam.near = 0.1;
    cam.far = 80;
    cam.updateProjectionMatrix();
    cam.lookAt(tx, ty, tz);
  }, [camera, aspect, tx, ty, tz, halfWidth, halfHeight, elevation, fov]);

  return null;
}

// ---------------------------------------------------------------------------
// Warm casino lighting + procedural environment (no external HDR fetch)
// ---------------------------------------------------------------------------

export function SceneLights3D({ lowQuality }: { lowQuality: boolean }) {
  return (
    <>
      <ambientLight intensity={0.34} />
      <hemisphereLight args={['#fff0d2', '#170d08', 0.55]} />

      <directionalLight
        position={[3.2, 6.2, 4.2]}
        intensity={2.15}
        color="#ffe7c2"
        castShadow={!lowQuality}
        shadow-mapSize-width={lowQuality ? 512 : 1536}
        shadow-mapSize-height={lowQuality ? 512 : 1536}
        shadow-camera-left={-3}
        shadow-camera-right={3}
        shadow-camera-top={3}
        shadow-camera-bottom={-3}
        shadow-camera-near={0.5}
        shadow-camera-far={18}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />

      <spotLight
        position={[-1.1, 4.4, 1.2]}
        angle={0.6}
        penumbra={0.8}
        intensity={lowQuality ? 30 : 52}
        distance={14}
        decay={2}
        color="#ffdfae"
      />

      <directionalLight position={[-4, 3.2, -3.5]} intensity={0.5} color="#9fc2ff" />

      <pointLight position={[1.5, 2.4, 3.0]} intensity={6} distance={9} decay={2} color="#ffd9a8" />

      <Environment resolution={lowQuality ? 32 : 64} frames={1}>
        <Lightformer
          form="rect"
          intensity={2.2}
          color="#fff0d0"
          position={[0, 5, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[8, 5, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.1}
          color="#ffc98a"
          position={[4, 2.5, 3]}
          rotation={[0, -Math.PI / 2.4, 0]}
          scale={[4, 3, 1]}
        />
        <Lightformer
          form="rect"
          intensity={0.8}
          color="#8fb3ff"
          position={[-4, 2.5, -2]}
          rotation={[0, Math.PI / 2.4, 0]}
          scale={[4, 3, 1]}
        />
      </Environment>
    </>
  );
}

// ---------------------------------------------------------------------------
// Dark casino carpet under the table
// ---------------------------------------------------------------------------

export function CasinoFloor() {
  return (
    <mesh position={[0, -0.004, 0.1]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <circleGeometry args={[9, 48]} />
      <meshStandardMaterial color="#150d0c" roughness={0.98} metalness={0} />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// Suspense/load progress overlay
// ---------------------------------------------------------------------------

export function SceneProgressOverlay() {
  const { active, progress } = useProgress();
  if (!active || progress >= 100) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/50 backdrop-blur-[2px]">
      <div className="flex items-center gap-3 rounded-full border border-gold/30 bg-black/70 px-5 py-2.5 text-sm font-medium text-gold shadow-xl">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
        Preparing the table… {Math.round(progress)}%
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Error boundary for GLB / WebGL failures
// ---------------------------------------------------------------------------

interface SceneErrorBoundaryProps {
  children: React.ReactNode;
  onError?: (error: unknown) => void;
}

interface SceneErrorBoundaryState {
  hasError: boolean;
}

export class SceneErrorBoundary extends Component<SceneErrorBoundaryProps, SceneErrorBoundaryState> {
  state: SceneErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): SceneErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('3D scene failed to initialise:', error);
    this.props.onError?.(error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-sm font-semibold text-gold">3D table could not be loaded</p>
          <p className="max-w-sm text-xs text-white/50">
            Check your connection and reload the page. Your balance and bets are safe.
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="rounded-full border border-gold/40 bg-gold/10 px-4 py-1.5 text-xs font-bold text-gold transition-colors hover:bg-gold/20"
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
