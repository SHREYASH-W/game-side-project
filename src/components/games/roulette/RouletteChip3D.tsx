'use client';

import { useMemo } from 'react';
import * as THREE from 'three';

interface ChipProps {
  denomination: number;
  x: number;
  y: number;
  z: number;
  rotationX?: number;
  rotationZ?: number;
  stackOffset?: number;
  onClick?: () => void;
}

// European-style chip colours by denomination
const CHIP_COLOURS: Record<number, string> = {
  1: '#ffffff',
  5: '#e74c3c',
  10: '#1abc9c',
  25: '#3498db',
  50: '#9b59b6',
  100: '#f1c40f',
  500: '#e67e22',
  1000: '#c0392b',
};

const CHIP_EDGE_COLOURS: Record<number, string> = {
  1: '#cccccc',
  5: '#c0392b',
  10: '#16a085',
  25: '#2980b9',
  50: '#8e44ad',
  100: '#f39c12',
  500: '#d35400',
  1000: '#a93226',
};

/** Generates a canvas texture with the chip denomination label and ring pattern. */
function createChipTexture(denomination: number): THREE.Texture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const colour = CHIP_COLOURS[denomination] ?? '#ffffff';
  const edgeColour = CHIP_EDGE_COLOURS[denomination] ?? '#cccccc';

  // Outer ring
  ctx.fillStyle = edgeColour;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 8, 0, Math.PI * 2);
  ctx.fill();

  // Inner face
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 24, 0, Math.PI * 2);
  ctx.fill();

  // Denomination text
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 110px Arial';
  ctx.fillText(String(denomination), size / 2, size / 2 + 16);

  // Highlight ring near edge
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 12, 0, Math.PI * 2);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

export function RouletteChip3D({
  denomination,
  x,
  y,
  z,
  rotationX = 0,
  rotationZ = 0,
  stackOffset = 0,
  onClick,
}: ChipProps) {
  const texture = useMemo(() => createChipTexture(denomination), [denomination]);

  const radius = 0.45;
  const thickness = 0.14;

  return (
    <mesh
      position={[x, y + stackOffset * 0.035, z]}
      rotation={[rotationX, 0, rotationZ]}
      onClick={onClick}
      castShadow
      receiveShadow
    >
      <cylinderGeometry args={[radius, radius, thickness, 32]} />
      <meshStandardMaterial
        color={CHIP_COLOURS[denomination] ?? '#ffffff'}
        roughness={0.35}
        metalness={0.15}
      />
      {/* Chip face with denomination */}
      <mesh
        position={[0, 0, thickness / 2 + 0.001]}
        rotation={[Math.PI, 0, 0]}
      >
        <cylinderGeometry args={[radius * 0.92, radius * 0.92, 0.002, 32]} />
        <meshBasicMaterial
          map={texture}
          transparent
          side={THREE.DoubleSide}
        />
      </mesh>
      {/* Edge marking rings */}
      <mesh position={[0, 0, -thickness / 2 - 0.001]}>
        <cylinderGeometry args={[radius * 0.98, radius * 0.98, 0.006, 32]} />
        <meshBasicMaterial color={CHIP_EDGE_COLOURS[denomination] ?? '#cccccc'} />
      </mesh>
    </mesh>
  );
}
