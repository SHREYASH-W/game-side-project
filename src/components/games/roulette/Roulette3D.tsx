'use client';

import React, { Component, Suspense, useEffect, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls, useProgress } from '@react-three/drei';
import * as THREE from 'three';

import { RouletteWheel3D, type SpinRequest } from './RouletteWheel3D';
import { RouletteBettingLayout, RouletteTableModel } from './RouletteBettingTable3D';
import { type BetSelection, type BetType } from './roulette-constants';

export type { SpinRequest };

// ---------------------------------------------------------------------------
// Quality detection (spec: lower-quality rendering for weaker devices)
// ---------------------------------------------------------------------------

export function detectLowQuality(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  return cores <= 4 || memory <= 2 || Boolean(coarse && cores <= 6);
}

// ---------------------------------------------------------------------------
// Camera framing — keeps the whole table in view on every aspect ratio
// ---------------------------------------------------------------------------

const CAMERA_TARGET = new THREE.Vector3(-0.02, 0.86, 0.2);

function CameraRig() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(size.height, 1);

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const fov = 36;
    cam.fov = fov;
    cam.aspect = aspect;
    const halfTan = Math.tan((fov * Math.PI) / 360);
    const elevation = (50 * Math.PI) / 180;
    const distForWidth = 1.56 / (halfTan * Math.max(aspect, 0.45));
    const distForHeight = 1.15 / halfTan;
    const dist = Math.max(distForWidth, distForHeight);
    cam.position.set(
      CAMERA_TARGET.x,
      CAMERA_TARGET.y + Math.sin(elevation) * dist,
      CAMERA_TARGET.z + Math.cos(elevation) * dist,
    );
    cam.near = 0.1;
    cam.far = 80;
    cam.updateProjectionMatrix();
    cam.lookAt(CAMERA_TARGET);
  }, [camera, aspect]);

  return null;
}

// ---------------------------------------------------------------------------
// Scene lighting + environment
// ---------------------------------------------------------------------------

function SceneLights({ lowQuality }: { lowQuality: boolean }) {
  return (
    <>
      <ambientLight intensity={0.32} />
      <hemisphereLight args={['#fff0d2', '#170d08', 0.55]} />

      {/* Warm key light from the player's upper-right */}
      <directionalLight
        position={[3.2, 6.2, 4.2]}
        intensity={2.1}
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

      {/* Warm pool of light over the wheel */}
      <spotLight
        position={[-1.1, 4.2, 1.0]}
        angle={0.55}
        penumbra={0.75}
        intensity={lowQuality ? 28 : 48}
        distance={14}
        decay={2}
        color="#ffdfae"
      />

      {/* Cool rim light for chrome highlights */}
      <directionalLight position={[-4, 3.2, -3.5]} intensity={0.55} color="#9fc2ff" />

      {/* Soft fill from the player side */}
      <pointLight position={[1.5, 2.2, 2.8]} intensity={6} distance={9} decay={2} color="#ffd9a8" />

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
// Scene contents (inside Canvas, suspended while GLBs load)
// ---------------------------------------------------------------------------

interface SceneContentsProps {
  bets: BetSelection[];
  winningNumber: number | null;
  spinRequest: SpinRequest | null;
  disabled: boolean;
  lowQuality: boolean;
  onPlaceBet: (type: BetType, value?: number) => void;
  onRemoveChip: (type: BetType, value?: number) => void;
  onRemoveBet: (type: BetType, value?: number) => void;
  onSpinComplete: () => void;
}

function SceneContents({
  bets,
  winningNumber,
  spinRequest,
  disabled,
  lowQuality,
  onPlaceBet,
  onRemoveChip,
  onRemoveBet,
  onSpinComplete,
}: SceneContentsProps) {
  return (
    <>
      <CameraRig />
      <color attach="background" args={['#0a0709']} />
      <fog attach="fog" args={['#0a0709', 8, 18]} />

      <SceneLights lowQuality={lowQuality} />

      {/* Casino carpet floor */}
      <mesh position={[0, -0.012, 0.2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[9, 48]} />
        <meshStandardMaterial color="#160d0c" roughness={0.98} metalness={0} />
      </mesh>

      {/* Table environment + live betting layout */}
      <RouletteTableModel />
      <RouletteBettingLayout
        bets={bets}
        winningNumber={winningNumber}
        disabled={disabled}
        onPlaceBet={onPlaceBet}
        onRemoveChip={onRemoveChip}
        onRemoveBet={onRemoveBet}
      />

      {/* Standalone 3D roulette wheel with rotating rotor + animated ball */}
      <RouletteWheel3D spinRequest={spinRequest} onSpinComplete={onSpinComplete} />

      <OrbitControls
        makeDefault
        target={[CAMERA_TARGET.x, CAMERA_TARGET.y, CAMERA_TARGET.z]}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.55}
        zoomSpeed={0.7}
        minDistance={2.4}
        maxDistance={9.5}
        minPolarAngle={0.45}
        maxPolarAngle={1.08}
        minAzimuthAngle={-0.5}
        maxAzimuthAngle={0.5}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Error boundary for GLB / WebGL failures
// ---------------------------------------------------------------------------

interface ErrorBoundaryState {
  hasError: boolean;
}

class SceneErrorBoundary extends Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('Roulette 3D scene failed to initialise:', error);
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

// ---------------------------------------------------------------------------
// Public scene component
// ---------------------------------------------------------------------------

export interface Roulette3DSceneProps {
  bets: BetSelection[];
  winningNumber: number | null;
  spinRequest: SpinRequest | null;
  disabled: boolean;
  onPlaceBet: (type: BetType, value?: number) => void;
  onRemoveChip: (type: BetType, value?: number) => void;
  onRemoveBet: (type: BetType, value?: number) => void;
  onSpinComplete: () => void;
}

export function Roulette3DScene({
  bets,
  winningNumber,
  spinRequest,
  disabled,
  onPlaceBet,
  onRemoveChip,
  onRemoveBet,
  onSpinComplete,
}: Roulette3DSceneProps) {
  const [lowQuality] = useState(() => detectLowQuality());
  const { active, progress } = useProgress();
  const showLoader = active && progress < 100;

  return (
    <div className="relative h-[430px] w-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_20%,#2a1710_0%,#0b0607_65%)] sm:h-[520px] lg:h-[600px]">
      <SceneErrorBoundary>
        <Canvas
          shadows={lowQuality ? false : 'soft'}
          dpr={lowQuality ? [1, 1.25] : [1, 1.75]}
          camera={{ fov: 36, near: 0.1, far: 80, position: [-0.06, 4.1, 3.0] }}
          gl={{
            antialias: !lowQuality,
            alpha: false,
            powerPreference: 'high-performance',
          }}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.05;
          }}
          style={{ touchAction: 'none' }}
        >
          <Suspense fallback={null}>
            <SceneContents
              bets={bets}
              winningNumber={winningNumber}
              spinRequest={spinRequest}
              disabled={disabled}
              lowQuality={lowQuality}
              onPlaceBet={onPlaceBet}
              onRemoveChip={onRemoveChip}
              onRemoveBet={onRemoveBet}
              onSpinComplete={onSpinComplete}
            />
          </Suspense>
        </Canvas>
      </SceneErrorBoundary>

      {showLoader && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/50 backdrop-blur-[2px]">
          <div className="flex items-center gap-3 rounded-full border border-gold/30 bg-black/70 px-5 py-2.5 text-sm font-medium text-gold shadow-xl">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
            Preparing the table… {Math.round(progress)}%
          </div>
        </div>
      )}

      {/* Subtle bottom vignette for HUD legibility */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/50 to-transparent" />
    </div>
  );
}
