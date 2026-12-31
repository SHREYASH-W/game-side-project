'use client';

import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const CARD_W = 0.055;
const CARD_H = CARD_W * 1.43; // standard playing card ratio ~ 2.5:3.5

let cardGeometry: THREE.PlaneGeometry | null = null;
function getCardGeometry(): THREE.PlaneGeometry {
  if (!cardGeometry) cardGeometry = new THREE.PlaneGeometry(CARD_W, CARD_H);
  return cardGeometry;
}

const suitSymbol: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const isRed = (suit: string) => suit === 'H' || suit === 'D';

const rankStr = (rank: number | string): string => {
  const map: Record<number | string, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 1: 'A' };
  return map[rank] ?? String(rank);
};

let backTexture: THREE.CanvasTexture | null = null;
function getBackTexture(): THREE.CanvasTexture {
  if (!backTexture) {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1a3a5a';
    ctx.fillRect(0, 0, size, size);
    // border pattern
    ctx.strokeStyle = '#c9a84c';
    ctx.lineWidth = 12;
    ctx.strokeRect(10, 10, size - 20, size - 20);
    ctx.lineWidth = 4;
    ctx.strokeRect(26, 26, size - 52, size - 52);
    // center motif
    ctx.fillStyle = 'rgba(201,168,76,0.15)';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.35, 0, Math.PI * 2);
    ctx.fill();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    backTexture = tex;
  }
  return backTexture;
}

const faceCache = new Map<string, THREE.CanvasTexture>();
function getFaceTexture(rank: number | string, suit: string): THREE.CanvasTexture {
  const key = `${rank}-${suit}`;
  const cached = faceCache.get(key);
  if (cached) return cached;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const red = isRed(suit);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, size - 12, size - 12);
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 14, size - 28, size - 28);
  // rank + suit in corners
  const fill = red ? '#8e1c22' : '#1a1a22';
  ctx.fillStyle = fill;
  ctx.font = 'bold 42px Georgia';
  ctx.textAlign = 'left';
  ctx.fillText(`${rankStr(rank)}${suitSymbol[suit]}`, 22, 56);
  ctx.font = 'bold 34px Georgia';
  ctx.fillText(`${rankStr(rank)}${suitSymbol[suit]}`, 22, 96);
  // inverted top-left corner
  ctx.save();
  ctx.translate(size, size);
  ctx.rotate(Math.PI);
  ctx.fillText(`${rankStr(rank)}${suitSymbol[suit]}`, 22, 56);
  ctx.font = 'bold 34px Georgia';
  ctx.fillText(`${rankStr(rank)}${suitSymbol[suit]}`, 22, 96);
  ctx.restore();
  // center suit symbol (large)
  ctx.font = `bold ${size * 0.45}px Georgia`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = red ? '#8e1c22cc' : '#1a1a22cc';
  ctx.fillText(suitSymbol[suit], size / 2, size / 2 + 6);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  faceCache.set(key, tex);
  return tex;
}

interface Card3DProps {
  rank?: number | string;
  suit?: string;
  hidden?: boolean;
  /** rotation in radians around Y to face a seat */
  rotationY?: number;
  /** pop-in animation delay */
  delay?: number;
}

export function Card3D({ rank, suit, hidden = false, rotationY = 0, delay = 0 }: Card3DProps) {
  const geometry = useMemo(() => getCardGeometry(), []);
  const faceRef = useRef<THREE.Mesh>(null);
  const backRef = useRef<THREE.Mesh>(null);
  const started = useRef(false);
  const showRef = useRef(false);

  useFrame((state) => {
    if (!started.current) {
      started.current = true;
      showRef.current = false;
    }
    const elapsed = state.clock.elapsedTime;
    const p = Math.min(Math.max(elapsed - delay, 0) / 0.35, 1);
    const scale = p < 1 ? 0.5 + 0.5 * p : 1;
    const rotY = rotationY + (1 - p) * Math.PI * 0.5;
    const group = (faceRef.current?.parent as any) ?? backRef.current?.parent;
    if (group) {
      group.scale.setScalar(scale);
      group.rotation.y = rotY;
      if (p >= 1 && !showRef.current) {
        showRef.current = true;
        if (faceRef.current) faceRef.current.visible = !hidden;
        if (backRef.current) backRef.current.visible = hidden;
      }
    }
  });

  const faceMat = useMemo(
    () =>
      hidden
        ? new THREE.MeshStandardMaterial({ color: '#1a3a5a', roughness: 0.4, metalness: 0.1 })
        : new THREE.MeshStandardMaterial({ map: getFaceTexture(rank as string, suit as string), roughness: 0.35, metalness: 0 }),
    [rank, suit, hidden],
  );
  const backMat = useMemo(() => new THREE.MeshStandardMaterial({ map: getBackTexture(), roughness: 0.4, metalness: 0.1 }), []);

  return (
    <group rotation={[0, rotationY, 0]}>
      <mesh ref={faceRef} geometry={geometry} material={faceMat} visible={!hidden} castShadow receiveShadow />
      <mesh ref={backRef} geometry={geometry} material={backMat} visible={hidden} castShadow receiveShadow />
    </group>
  );
}

export { CARD_W, CARD_H };
