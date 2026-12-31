'use client';

import { useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

import { chipStyleFor, chipLabel } from './roulette-constants';

export const CHIP_RADIUS = 0.04;
export const CHIP_HEIGHT = 0.011;
export const CHIP_STACK_STEP = CHIP_HEIGHT + 0.0014;

let chipGeometry: THREE.CylinderGeometry | null = null;
function getChipGeometry(): THREE.CylinderGeometry {
  if (!chipGeometry) {
    // Material groups: 0 = side (edge), 1 = top cap, 2 = bottom cap.
    chipGeometry = new THREE.CylinderGeometry(CHIP_RADIUS, CHIP_RADIUS, CHIP_HEIGHT, 56, 1, false);
  }
  return chipGeometry;
}

interface ChipMaterialSet {
  materials: THREE.Material[];
}

const materialCache = new Map<number, ChipMaterialSet>();

function createChipTopTexture(denomination: number): THREE.CanvasTexture {
  const style = chipStyleFor(denomination);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Base face
  ctx.fillStyle = style.base;
  ctx.fillRect(0, 0, size, size);

  // Subtle radial shading for depth
  const grad = ctx.createRadialGradient(c, c, size * 0.1, c, c, size * 0.5);
  grad.addColorStop(0, 'rgba(255,255,255,0.16)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.5, 0, Math.PI * 2);
  ctx.fill();

  // Edge inserts around the rim (12 contrasting blocks)
  ctx.fillStyle = style.stripe;
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2 + 0.04;
    const a1 = a0 + (Math.PI * 2) / 12 - 0.08;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.475, a0, a1);
    ctx.arc(c, c, size * 0.39, a1, a0, true);
    ctx.closePath();
    ctx.fill();
  }

  // Outer fine ring
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.5 - 3, 0, Math.PI * 2);
  ctx.stroke();

  // Inner decorative ring
  ctx.strokeStyle = style.stripe;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, size * 0.31, 0, Math.PI * 2);
  ctx.stroke();

  // Denomination text
  const label = chipLabel(denomination);
  ctx.fillStyle = style.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${label.length > 2 ? 70 : 92}px Georgia, "Times New Roman", serif`;
  ctx.fillText(label, c, c + 4);
  ctx.font = '600 18px Arial, sans-serif';
  ctx.globalAlpha = 0.7;
  ctx.fillText('CASINO', c, c + 62);
  ctx.globalAlpha = 1;

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createChipSideTexture(denomination: number): THREE.CanvasTexture {
  const style = chipStyleFor(denomination);
  const w = 256;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = style.base;
  ctx.fillRect(0, 0, w, h);

  // Edge spots — 8 contrasting inserts around the circumference
  ctx.fillStyle = style.stripe;
  const spots = 8;
  for (let i = 0; i < spots; i++) {
    const x = (i / spots) * w + w / (spots * 4);
    ctx.fillRect(x, 0, w / (spots * 2), h);
  }
  // Shading top and bottom of chip edge
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(255,255,255,0.22)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0)');
  grad.addColorStop(0.7, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function getChipMaterials(denomination: number): THREE.Material[] {
  const cached = materialCache.get(denomination);
  if (cached) return cached.materials;

  const style = chipStyleFor(denomination);
  const topTex = createChipTopTexture(denomination);
  const sideTex = createChipSideTexture(denomination);

  const side = new THREE.MeshStandardMaterial({
    map: sideTex,
    roughness: 0.38,
    metalness: style.metalness,
    envMapIntensity: 0.9,
  });
  const top = new THREE.MeshStandardMaterial({
    map: topTex,
    roughness: 0.26,
    metalness: style.metalness,
    envMapIntensity: 1.1,
  });
  const bottom = new THREE.MeshStandardMaterial({
    map: topTex,
    roughness: 0.4,
    metalness: style.metalness,
    envMapIntensity: 0.7,
  });

  const set: ChipMaterialSet = { materials: [side, top, bottom] };
  materialCache.set(denomination, set);
  return set.materials;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export interface RouletteChip3DProps {
  denomination: number;
  /** World position of the chip's base centre (bottom of the chip). */
  x: number;
  y: number;
  z: number;
  /** Extra Y rotation for a natural scattered stack look. */
  rotationY?: number;
  /** 0 = bottom of stack, 1 = next, ... used for the drop-in delay. */
  stackIndex?: number;
  onClick?: (event: ThreeEvent<MouseEvent>) => void;
}

/**
 * Procedural, reusable 3D casino chip. Geometry + materials are shared per
 * denomination; each instance only owns a tiny drop-in animation.
 */
export function RouletteChip3D({
  denomination,
  x,
  y,
  z,
  rotationY = 0,
  stackIndex = 0,
  onClick,
}: RouletteChip3DProps) {
  const geometry = useMemo(() => getChipGeometry(), []);
  const materials = useMemo(() => getChipMaterials(denomination), [denomination]);
  const groupRef = useRef<THREE.Group>(null);
  const startRef = useRef<number | null>(null);
  const baseY = y + stackIndex * CHIP_STACK_STEP;

  useFrame((state) => {
    const group = groupRef.current;
    if (!group) return;
    if (startRef.current === null) startRef.current = state.clock.elapsedTime;
    const p = Math.min((state.clock.elapsedTime - startRef.current) / 0.26, 1);
    if (p >= 1) {
      group.scale.setScalar(1);
      group.position.y = baseY;
      return;
    }
    const eased = easeOutBack(p);
    group.scale.setScalar(0.55 + 0.45 * eased);
    group.position.y = baseY + (1 - p) * 0.055;
  });

  return (
    <group ref={groupRef} position={[x, baseY + 0.055, z]} rotation={[0, rotationY, 0]}>
      <mesh
        geometry={geometry}
        material={materials}
        castShadow
        receiveShadow
        onClick={
          onClick
            ? (e) => {
                e.stopPropagation();
                onClick(e);
              }
            : undefined
        }
        onPointerOver={
          onClick
            ? (e) => {
                e.stopPropagation();
                document.body.style.cursor = 'pointer';
              }
            : undefined
        }
        onPointerOut={
          onClick
            ? (e) => {
                e.stopPropagation();
                document.body.style.cursor = '';
              }
            : undefined
        }
      />
    </group>
  );
}
