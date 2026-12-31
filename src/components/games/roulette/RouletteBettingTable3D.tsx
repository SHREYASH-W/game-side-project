'use client';

import { useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

import { CHIP_HEIGHT, RouletteChip3D } from './RouletteChip3D';
import {
  BET_SPOTS,
  BET_SPOT_BY_KEY,
  FELT_Y,
  betKey,
  type BetSelection,
  type BetSpot,
  type BetType,
} from './roulette-constants';

export const TABLE_MODEL_URL = '/models/roulette/roulette-table.glb';

const LABEL_Y = FELT_Y + 0.0035;
const HIGHLIGHT_Y = FELT_Y + 0.002;
const CHIP_BASE_Y = FELT_Y + 0.0045 + CHIP_HEIGHT / 2;

// ---------------------------------------------------------------------------
// Label textures & materials (cached per spot)
// ---------------------------------------------------------------------------

interface SpotVisual {
  material: THREE.MeshBasicMaterial;
  planeW: number;
  planeH: number;
}

const spotVisualCache = new Map<string, SpotVisual>();

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function createSpotVisual(spot: BetSpot): SpotVisual {
  const cached = spotVisualCache.get(spot.key);
  if (cached) return cached;

  const isNumber = spot.kind === 'number' || spot.kind === 'zero';
  let canvasW: number;
  let canvasH: number;
  let planeW: number;
  let planeH: number;

  if (isNumber) {
    planeW = 0.08;
    planeH = 0.08;
    canvasW = 160;
    canvasH = 160;
  } else if (spot.kind === 'column') {
    planeW = spot.w * 0.86;
    planeH = spot.h * 0.86;
    canvasW = 160;
    canvasH = Math.round(canvasW * (planeH / planeW));
  } else if (spot.kind === 'dozen') {
    planeW = spot.w * 0.9;
    planeH = spot.h * 0.82;
    canvasW = 512;
    canvasH = Math.round(canvasW * (planeH / planeW));
  } else {
    planeW = spot.w * 0.9;
    planeH = spot.h * 0.82;
    canvasW = 320;
    canvasH = Math.round(canvasW * (planeH / planeW));
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvasW, canvasH);

  if (isNumber) {
    const size = canvasW;
    ctx.font = '800 92px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(spot.label, size / 2, size / 2 + 4);
    ctx.fillStyle = '#fbf4df';
    ctx.fillText(spot.label, size / 2, size / 2 + 4);
  } else {
    // Plate / pill behind the label so outside bets are easy to read
    const pad = 3;
    const radius = Math.min(canvasH, canvasW) * 0.18;
    let fill = 'rgba(6, 22, 14, 0.6)';
    if (spot.tone === 'red') fill = 'rgba(110, 14, 20, 0.78)';
    if (spot.tone === 'black') fill = 'rgba(8, 8, 12, 0.82)';
    roundedRect(ctx, pad, pad, canvasW - pad * 2, canvasH - pad * 2, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = Math.max(2, canvasH * 0.02);
    ctx.strokeStyle = 'rgba(232, 201, 109, 0.55)';
    ctx.stroke();

    const fontSize = Math.round(canvasH * (spot.kind === 'column' ? 0.34 : 0.46));
    ctx.font = `800 ${fontSize}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = spot.kind === 'column' ? '#e8c96d' : '#f8f2e1';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 6;
    ctx.fillText(spot.label, canvasW / 2, canvasH / 2 + fontSize * 0.04);
    ctx.shadowBlur = 0;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });

  const visual: SpotVisual = { material, planeW, planeH };
  spotVisualCache.set(spot.key, visual);
  return visual;
}

// ---------------------------------------------------------------------------
// Individual clickable/hoverable betting spot
// ---------------------------------------------------------------------------

interface BetSpotMeshProps {
  spot: BetSpot;
  disabled: boolean;
  onPlaceBet: (type: BetType, value?: number) => void;
  onRemoveBet: (type: BetType, value?: number) => void;
}

function BetSpotMesh({
  spot,
  disabled,
  onPlaceBet,
  onRemoveBet,
}: BetSpotMeshProps) {
  const visual = useMemo(() => createSpotVisual(spot), [spot]);
  const [hovered, setHovered] = useState(false);
  const downRef = useRef<{ x: number; y: number; button: number } | null>(null);

  const highlightW = spot.w * 0.94;
  const highlightH = spot.h * 0.94;

  return (
    <group position={[spot.x, 0, spot.z]}>
      {hovered && !disabled && (
        <>
          <mesh position={[0, HIGHLIGHT_Y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[highlightW, highlightH]} />
            <meshBasicMaterial
              color="#ffe9a6"
              transparent
              opacity={0.18}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, HIGHLIGHT_Y + 0.0004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[highlightW, highlightH]} />
            <meshBasicMaterial
              color="#ffd77a"
              wireframe
              transparent
              opacity={0.6}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        </>
      )}

      <mesh
        position={[0, LABEL_Y, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={visual.material}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          setHovered(true);
          if (!disabled) document.body.style.cursor = 'pointer';
        }}
        onPointerOut={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          setHovered(false);
          document.body.style.cursor = '';
        }}
        onPointerDown={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          downRef.current = {
            x: e.nativeEvent.clientX,
            y: e.nativeEvent.clientY,
            button: e.nativeEvent.button,
          };
        }}
        onPointerUp={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          const down = downRef.current;
          downRef.current = null;
          if (!down) return;
          const button = e.nativeEvent.button;
          if (button === 2 || down.button === 2) {
            if (!disabled) onRemoveBet(spot.type, spot.value);
            return;
          }
          if (disabled || down.button !== 0) return;
          const moved = Math.hypot(
            e.nativeEvent.clientX - down.x,
            e.nativeEvent.clientY - down.y,
          );
          if (moved > 8) return;
          onPlaceBet(spot.type, spot.value);
        }}
        onContextMenu={(e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation();
          e.nativeEvent.preventDefault();
          if (!disabled) onRemoveBet(spot.type, spot.value);
        }}
      >
        <planeGeometry args={[visual.planeW, visual.planeH]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Pulsing glow for the winning number cell
// ---------------------------------------------------------------------------

function WinningSpotGlow({ spot }: { spot: BetSpot }) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  useFrame((state) => {
    if (matRef.current) {
      matRef.current.opacity = 0.38 + 0.28 * Math.sin(state.clock.elapsedTime * 4.5);
    }
  });
  return (
    <mesh position={[spot.x, HIGHLIGHT_Y + 0.0008, spot.z]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[spot.w * 0.96, spot.h * 0.96]} />
      <meshBasicMaterial
        ref={matRef}
        color="#f2cf6c"
        transparent
        opacity={0.5}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// Main table + layout + chips
// ---------------------------------------------------------------------------

interface RouletteBettingTable3DProps {
  bets: BetSelection[];
  winningNumber: number | null;
  disabled: boolean;
  onPlaceBet: (type: BetType, value?: number) => void;
  onRemoveChip: (type: BetType, value?: number) => void;
  onRemoveBet: (type: BetType, value?: number) => void;
}

/** Small deterministic hash so chip stacks have stable natural scatter. */
function hashKey(key: string, i: number): number {
  let h = 2166136261 ^ i;
  for (let k = 0; k < key.length; k++) {
    h ^= key.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  // unit float [0,1)
  return ((h >>> 0) % 10000) / 10000;
}

export function RouletteTableModel() {
  const gltf = useGLTF(TABLE_MODEL_URL);
  const table = useMemo(() => {
    const root = gltf.scene.clone(true);
    const hideMats = new Set(['Chip_Red', 'Chip_Blue', 'Chip_Green', 'Chip_Black', 'Chip_White']);
    root.traverse((o) => {
      if (o.name === 'Roulette_Table_Wheel') {
        // Replace the baked-in wheel with the standalone roulette-wheel.glb
        o.visible = false;
        return;
      }
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.Material | THREE.Material[];
      const name = Array.isArray(mat) ? mat[0]?.name ?? '' : mat?.name ?? '';
      if (hideMats.has(name)) {
        // Decorative baked-in chips would collide with the live chip stacks.
        mesh.visible = false;
        return;
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    return root;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gltf]);

  return <primitive object={table} />;
}

export function RouletteBettingLayout({
  bets,
  winningNumber,
  disabled,
  onPlaceBet,
  onRemoveChip,
  onRemoveBet,
}: RouletteBettingTable3DProps) {
  const winningSpot =
    winningNumber !== null ? BET_SPOT_BY_KEY[betKey('single', winningNumber)] : undefined;

  return (
    <group>
      {BET_SPOTS.map((spot) => (
        <BetSpotMesh
          key={spot.key}
          spot={spot}
          disabled={disabled}
          onPlaceBet={onPlaceBet}
          onRemoveBet={onRemoveBet}
        />
      ))}

      {winningSpot && <WinningSpotGlow spot={winningSpot} />}

      {/* Live 3D chip stacks */}
      {bets.map((bet) => {
        const key = betKey(bet.type, bet.value);
        const spot = BET_SPOT_BY_KEY[key];
        if (!spot) return null;
        return bet.chips.map((denomination, i) => {
          const jx = (hashKey(key, i * 2) - 0.5) * 0.0045;
          const jz = (hashKey(key, i * 2 + 1) - 0.5) * 0.0045;
          const rot = hashKey(key, i + 100) * Math.PI * 2;
          return (
            <RouletteChip3D
              key={`${key}-${i}-${denomination}`}
              denomination={denomination}
              x={spot.x + jx}
              y={CHIP_BASE_Y}
              z={spot.z + jz}
              rotationY={rot}
              stackIndex={i}
              onClick={
                disabled
                  ? undefined
                  : () => {
                      // Top chip of a stack is the last one rendered; clicking
                      // any chip removes the top chip (see handler below).
                      onRemoveChip(bet.type, bet.value);
                    }
              }
            />
          );
        });
      })}
    </group>
  );
}

useGLTF.preload(TABLE_MODEL_URL);
