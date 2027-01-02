'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, useGLTF, useProgress } from '@react-three/drei';
import * as THREE from 'three';

import { RefreshCw } from '@/components/ui/Icons';
import { detectLowQuality } from '@/components/games/three-utils';
import {
  CasinoFloor,
  SceneErrorBoundary,
  SceneLights3D,
} from '@/components/games/Scene3DHelpers';

const CAGE_URL = '/models/casino/cashier-cage.glb';
useGLTF.preload(CAGE_URL);

interface CashierCage3DProps {
  lowQuality?: boolean;
}

// ---------------------------------------------------------------------------
// Camera framing — starts close on the cage and adapts to the card's aspect
// ---------------------------------------------------------------------------

const CAMERA_TARGET = new THREE.Vector3(0, 1.3, -0.15);
const CAMERA_FOV = 38;
const CAMERA_AZIMUTH = 0.34; // slight three-quarter view from the right
const CAMERA_ELEVATION = 0.2;

function CameraRig({ resetNonce }: { resetNonce: number }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(size.height, 1);

  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const fov = CAMERA_FOV;
    cam.fov = fov;
    cam.aspect = aspect;

    const halfTan = Math.tan((fov * Math.PI) / 360);
    // The cage is ~3.8 wide and ~2.7 tall (including the carpet ring).
    const distForWidth = 2.3 / (halfTan * Math.max(aspect, 0.45));
    const distForHeight = 1.72 / halfTan;
    const dist = Math.max(distForWidth, distForHeight);

    const cosEl = Math.cos(CAMERA_ELEVATION);
    cam.position.set(
      CAMERA_TARGET.x + Math.sin(CAMERA_AZIMUTH) * cosEl * dist,
      CAMERA_TARGET.y + Math.sin(CAMERA_ELEVATION) * dist,
      CAMERA_TARGET.z + Math.cos(CAMERA_AZIMUTH) * cosEl * dist,
    );
    cam.near = 0.1;
    cam.far = 40;
    cam.updateProjectionMatrix();
    cam.lookAt(CAMERA_TARGET);
  }, [camera, aspect, resetNonce]);

  return null;
}

// ---------------------------------------------------------------------------
// "CASHIER" sign texture drawn onto the blank sign panel
// ---------------------------------------------------------------------------

function makeSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const bg = ctx.createLinearGradient(0, 0, 0, canvas.height);
    bg.addColorStop(0, '#2a1420');
    bg.addColorStop(0.5, '#170a11');
    bg.addColorStop(1, '#2a1420');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, canvas.width - 10, canvas.height - 10);
    ctx.strokeStyle = 'rgba(255,224,150,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);

    const diamond = (cx: number, cy: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fillStyle = '#e7c56a';
      ctx.fill();
    };
    diamond(62, 64, 11);
    diamond(962, 64, 11);

    ctx.fillStyle = '#f4dc9a';
    ctx.font = 'bold 78px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const spaced = ctx as unknown as { letterSpacing?: string };
    if ('letterSpacing' in ctx) spaced.letterSpacing = '8px';
    ctx.fillText('CASHIER', canvas.width / 2, 68);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// ---------------------------------------------------------------------------
// Cashier cage model (kept static — user orbits it with OrbitControls)
// ---------------------------------------------------------------------------

function CageModel() {
  const gltf = useGLTF(CAGE_URL);
  const signTexture = useMemo(() => makeSignTexture(), []);

  const prepared = useMemo(() => {
    const clone = gltf.scene.clone(true);
    const materialCache = new Map<THREE.Material, THREE.Material>();

    const prepareMaterial = (source: THREE.Material): THREE.Material => {
      const cached = materialCache.get(source);
      if (cached) return cached;

      const material = source.clone();
      const name = source.name || '';
      const std = material as THREE.MeshStandardMaterial;

      if (std.isMeshStandardMaterial) {
        switch (name) {
          case 'Gold':
            std.metalness = 0.92;
            std.roughness = 0.24;
            break;
          case 'Marble':
            std.metalness = 0.05;
            std.roughness = 0.22;
            break;
          case 'Wood_Dark':
            std.roughness = 0.62;
            break;
          case 'Carpet':
            std.roughness = 1;
            break;
          case 'Lamp_Shade':
            std.emissive = new THREE.Color('#ffbf6b');
            std.emissiveIntensity = 0.55;
            break;
          default:
            break;
        }
        std.needsUpdate = true;
      }

      materialCache.set(source, material);
      return material;
    };

    clone.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map(prepareMaterial);
      } else if (mesh.material) {
        mesh.material = prepareMaterial(mesh.material);
      }
    });

    return { clone };
  }, [gltf]);

  return (
    <group>
      <primitive object={prepared.clone} />
      {/* The sign panel has no UVs, so overlay a textured quad in front of it */}
      <mesh position={[0, 2.385, 0.045]}>
        <planeGeometry args={[1.92, 0.24]} />
        <meshBasicMaterial map={signTexture} toneMapped={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Scene contents
// ---------------------------------------------------------------------------

interface SceneContentsProps {
  lowQuality: boolean;
  resetNonce: number;
  onInteract: () => void;
}

function SceneContents({ lowQuality, resetNonce, onInteract }: SceneContentsProps) {
  return (
    <>
      <CameraRig resetNonce={resetNonce} />
      <color attach="background" args={['#0b0810']} />
      <fog attach="fog" args={['#0b0810', 7, 18]} />

      <SceneLights3D lowQuality={lowQuality} />
      <CasinoFloor />

      <CageModel />

      <OrbitControls
        key={resetNonce}
        makeDefault
        target={[CAMERA_TARGET.x, CAMERA_TARGET.y, CAMERA_TARGET.z]}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.65}
        zoomSpeed={0.75}
        minDistance={2.3}
        maxDistance={9.5}
        minPolarAngle={0.35}
        maxPolarAngle={1.5}
        minAzimuthAngle={-1.0}
        maxAzimuthAngle={1.0}
        onStart={onInteract}
      />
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
  const [resetNonce, setResetNonce] = useState(0);
  const [interacted, setInteracted] = useState(false);

  const handleInteract = useCallback(() => setInteracted(true), []);
  const handleReset = useCallback(() => {
    setResetNonce((n) => n + 1);
    setInteracted(false);
  }, []);

  return (
    <div
      className="relative h-full w-full cursor-grab touch-none select-none overflow-hidden bg-[#0b0810] active:cursor-grabbing"
      role="application"
      aria-label="Interactive 3D cashier cage. Drag to rotate, scroll to zoom, double-click to reset the view."
      onDoubleClick={handleReset}
    >
      <SceneErrorBoundary onError={() => {}}>
        <Canvas
          shadows={quality ? false : 'soft'}
          dpr={quality ? [1, 1.25] : [1, 1.75]}
          camera={{ fov: CAMERA_FOV, near: 0.1, far: 40, position: [1.6, 2.3, 4.6] }}
          gl={{ antialias: !quality, alpha: false, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.outputColorSpace = THREE.SRGBColorSpace;
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.1;
          }}
          style={{ touchAction: 'none', cursor: 'inherit' }}
        >
          <Suspense fallback={null}>
            <SceneContents
              lowQuality={quality}
              resetNonce={resetNonce}
              onInteract={handleInteract}
            />
          </Suspense>
        </Canvas>
      </SceneErrorBoundary>

      {/* Interaction hint — fades away once the user starts orbiting */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center transition-opacity duration-500 ${
          interacted ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <span className="rounded-full border border-white/10 bg-black/55 px-3.5 py-1.5 text-[11px] font-medium tracking-wide text-white/70 backdrop-blur-sm">
          Drag to rotate · Scroll to zoom
        </span>
      </div>

      {interacted && (
        <button
          type="button"
          onClick={handleReset}
          className="absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-white/10 bg-black/55 px-3 py-1.5 text-[11px] font-semibold text-white/80 backdrop-blur-sm transition-colors hover:border-[color:var(--accent)] hover:text-[color:var(--accent)]"
          aria-label="Reset 3D view"
        >
          <RefreshCw size={12} />
          Reset view
        </button>
      )}

      {showLoader && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/60 backdrop-blur-[2px]">
          <div className="flex items-center gap-3 rounded-full border border-gold/30 bg-black/70 px-5 py-2.5 text-sm font-medium text-gold shadow-xl">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
            Preparing the cashier cage… {Math.round(progress)}%
          </div>
        </div>
      )}
    </div>
  );
}

export default CashierCage3DScene;
