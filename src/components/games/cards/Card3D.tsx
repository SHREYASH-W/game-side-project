'use client';

import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/** Card dimensions in table world units (felt is ~2.25 units wide). */
export const CARD_W = 0.115;
export const CARD_H = CARD_W * 1.4;

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

function isRedSuit(suit: string): boolean {
  return suit === 'H' || suit === 'D';
}

/** Convert numeric evaluator ranks (11-14) to display ranks. */
export function rankLabel(rank: number | string | undefined): string {
  if (rank === undefined || rank === null) return '';
  const map: Record<string, string> = {
    '1': 'A',
    '11': 'J',
    '12': 'Q',
    '13': 'K',
    '14': 'A',
  };
  return map[String(rank)] ?? String(rank);
}

/** Convert numeric evaluator suits (or single-letter suits) to symbols. */
export function suitSymbol(suit: string | undefined): string {
  if (!suit) return '';
  return SUIT_SYMBOL[suit] ?? suit;
}

// ---------------------------------------------------------------------------
// Shared, lazily generated canvas textures + materials.
// There are only 52 faces and 1 back, so caching for the page lifetime is
// intentional and avoids re-uploading textures on every deal.
// ---------------------------------------------------------------------------

const TEX_W = 360;
const TEX_H = Math.round(TEX_W * (CARD_H / CARD_W)); // 504

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

let backTexture: THREE.CanvasTexture | null = null;
function getBackTexture(): THREE.CanvasTexture {
  if (backTexture) return backTexture;
  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d')!;

  // Deep navy background with rounded corners
  ctx.clearRect(0, 0, TEX_W, TEX_H);
  roundedRectPath(ctx, 0, 0, TEX_W, TEX_H, 26);
  ctx.fillStyle = '#12345c';
  ctx.fill();
  ctx.save();
  roundedRectPath(ctx, 0, 0, TEX_W, TEX_H, 26);
  ctx.clip();

  // Diagonal lattice motif
  ctx.strokeStyle = 'rgba(201,168,76,0.16)';
  ctx.lineWidth = 5;
  for (let i = -TEX_H; i < TEX_W + TEX_H; i += 34) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + TEX_H, TEX_H);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, TEX_H);
    ctx.lineTo(i + TEX_H, 0);
    ctx.stroke();
  }

  // Center medallion
  const cx = TEX_W / 2;
  const cy = TEX_H / 2;
  ctx.fillStyle = 'rgba(201,168,76,0.18)';
  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#c9a84c';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(cx, cy, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 86, 0, Math.PI * 2);
  ctx.stroke();

  // Diamond in the medallion
  ctx.fillStyle = 'rgba(201,168,76,0.85)';
  ctx.beginPath();
  ctx.moveTo(cx, cy - 52);
  ctx.lineTo(cx + 38, cy);
  ctx.lineTo(cx, cy + 52);
  ctx.lineTo(cx - 38, cy);
  ctx.closePath();
  ctx.fill();

  // Frame
  ctx.strokeStyle = '#c9a84c';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, TEX_W - 28, TEX_H - 28);
  ctx.lineWidth = 3;
  ctx.strokeRect(30, 30, TEX_W - 60, TEX_H - 60);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  backTexture = tex;
  return tex;
}

const faceTextureCache = new Map<string, THREE.CanvasTexture>();
function getFaceTexture(rank: number | string, suit: string): THREE.CanvasTexture {
  const displayRank = rankLabel(rank);
  const symbol = suitSymbol(suit);
  const key = `${displayRank}-${suit}`;
  const cached = faceTextureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext('2d')!;
  const red = isRedSuit(suit);
  const ink = red ? '#a51d28' : '#16161e';

  // Card stock
  ctx.clearRect(0, 0, TEX_W, TEX_H);
  roundedRectPath(ctx, 0, 0, TEX_W, TEX_H, 26);
  ctx.fillStyle = '#fbfaf5';
  ctx.fill();
  ctx.save();
  roundedRectPath(ctx, 0, 0, TEX_W, TEX_H, 26);
  ctx.clip();
  const sheen = ctx.createLinearGradient(0, 0, TEX_W, TEX_H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.9)');
  sheen.addColorStop(0.5, 'rgba(248,246,238,0.4)');
  sheen.addColorStop(1, 'rgba(224,220,208,0.55)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  // Inner frame
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 3;
  roundedRectPath(ctx, 12, 12, TEX_W - 24, TEX_H - 24, 20);
  ctx.stroke();

  // Corner indices
  const drawCorner = (flip: boolean) => {
    ctx.save();
    if (flip) {
      ctx.translate(TEX_W, TEX_H);
      ctx.rotate(Math.PI);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.font = `800 ${displayRank.length > 1 ? 58 : 66}px Georgia, "Times New Roman", serif`;
    ctx.fillText(displayRank, 52, 66);
    ctx.font = '54px Georgia, "Times New Roman", serif';
    ctx.fillText(symbol, 52, 126);
    ctx.restore();
  };
  drawCorner(false);
  drawCorner(true);

  // Center motif
  const cx = TEX_W / 2;
  const cy = TEX_H / 2;
  const isFace = ['J', 'Q', 'K'].includes(displayRank);
  if (isFace) {
    ctx.strokeStyle = red ? 'rgba(165,29,40,0.35)' : 'rgba(22,22,30,0.35)';
    ctx.lineWidth = 4;
    roundedRectPath(ctx, cx - 84, cy - 118, 168, 236, 16);
    ctx.stroke();
    ctx.fillStyle = 'rgba(201,168,76,0.18)';
    roundedRectPath(ctx, cx - 78, cy - 112, 156, 224, 12);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    ctx.font = '800 128px Georgia, "Times New Roman", serif';
    ctx.fillText(displayRank, cx, cy - 10);
    ctx.font = '64px Georgia, "Times New Roman", serif';
    ctx.fillText(symbol, cx, cy + 82);
  } else {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = ink;
    const big = displayRank === 'A' ? 170 : 150;
    ctx.font = `${big}px Georgia, "Times New Roman", serif`;
    ctx.fillText(symbol, cx, cy + 8);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  faceTextureCache.set(key, tex);
  return tex;
}

let backMaterial: THREE.MeshStandardMaterial | null = null;
function getBackMaterial(): THREE.MeshStandardMaterial {
  if (backMaterial) return backMaterial;
  backMaterial = new THREE.MeshStandardMaterial({
    map: getBackTexture(),
    roughness: 0.46,
    metalness: 0.04,
    transparent: true,
    alphaTest: 0.5,
  });
  return backMaterial;
}

const faceMaterialCache = new Map<string, THREE.MeshStandardMaterial>();
function getFaceMaterial(rank: number | string, suit: string): THREE.MeshStandardMaterial {
  const key = `${rankLabel(rank)}-${suit}`;
  const cached = faceMaterialCache.get(key);
  if (cached) return cached;
  const material = new THREE.MeshStandardMaterial({
    map: getFaceTexture(rank, suit),
    roughness: 0.5,
    metalness: 0.0,
    transparent: true,
    alphaTest: 0.5,
  });
  faceMaterialCache.set(key, material);
  return material;
}

// Shared flat card geometry: plane in local XY, rotated flat onto the felt.
let cardGeometry: THREE.PlaneGeometry | null = null;
function getCardGeometry(): THREE.PlaneGeometry {
  if (!cardGeometry) {
    cardGeometry = new THREE.PlaneGeometry(CARD_W, CARD_H);
    // Move origin to the card center (already centered) — kept for clarity.
    cardGeometry.computeVertexNormals();
  }
  return cardGeometry;
}

export interface Card3DProps {
  /** Accepts poker numeric ranks (2-14) or blackjack rank strings (A, K, 10...). */
  rank?: number | string;
  suit?: string;
  hidden?: boolean;
  /** Rotation around the vertical (Y) axis, used to face a seat. */
  rotationY?: number;
  /** Seconds to wait before the drop-in animation starts. */
  delay?: number;
}

export function Card3D({ rank, suit, hidden = false, rotationY = 0, delay = 0 }: Card3DProps) {
  const groupRef = useRef<THREE.Group>(null);
  const elapsedRef = useRef(0);
  const settledRef = useRef(false);

  const showBack = hidden || !suit || rank === undefined || rank === null || suitSymbol(suit) === '';
  const material = showBack ? getBackMaterial() : getFaceMaterial(rank as number | string, suit as string);

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;
    if (settledRef.current) return;

    elapsedRef.current += Math.min(delta, 0.05);
    const t = elapsedRef.current;
    if (t < delay) {
      group.position.y = 0;
      group.scale.setScalar(0.92);
      group.visible = false;
      return;
    }

    group.visible = true;
    const p = Math.min((t - delay) / 0.3, 1);
    if (p >= 1) {
      settledRef.current = true;
      group.position.y = 0;
      group.scale.setScalar(1);
      return;
    }
    const eased = 1 - Math.pow(1 - p, 3);
    group.position.y = (1 - eased) * 0.035;
    group.scale.setScalar(0.86 + 0.14 * eased);
  });

  return (
    <group ref={groupRef} rotation={[0, rotationY, 0]}>
      {/* Plane is rotated flat: its texture top points toward -Z. */}
      <mesh
        geometry={getCardGeometry()}
        material={material}
        rotation={[-Math.PI / 2, 0, 0]}
        castShadow
        receiveShadow
      />
    </group>
  );
}
