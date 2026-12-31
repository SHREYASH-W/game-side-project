'use client';

import { useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

import { detectLowQuality } from '@/components/games/roulette/Roulette3D';

export const BLACKJACK_TABLE_URL = '/models/cards/blackjack-table.glb';
export const POKER_TABLE_URL = '/models/cards/poker-table.glb';

const hideNames = new Set([
  'Chip_Red', 'Chip_Blue', 'Chip_Green', 'Chip_Black', 'Chip_Purple', 'Chip_White',
  'Chip_White_Stack',
  'Card_Face', 'Card_Back',
]);

interface CardTable3DProps {
  tableUrl: string;
  lowQuality?: boolean;
}

export function CardTable3D({ tableUrl, lowQuality = false }: CardTable3DProps) {
  const gltf = useGLTF(tableUrl);
  const [low] = lowQuality ? [true] : [detectLowQuality()];

  const table = useMemo(() => {
    const root = gltf.scene.clone(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const mat = mesh.material as THREE.Material | THREE.Material[];
      const name = Array.isArray(mat) ? mat[0]?.name ?? '' : mat?.name ?? '';
      if (hideNames.has(name)) {
        // Hide baked-in decorative chips/cards; we render our own.
        mesh.visible = false;
      }
    });
    return root;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gltf]);

  return <primitive object={table} />;
}

export interface CardTableSceneProps {
  tableUrl: string;
  lowQuality?: boolean;
  children?: React.ReactNode;
}

export function CardTableScene({ tableUrl, lowQuality = false, children }: CardTableSceneProps) {
  return <CardTable3D tableUrl={tableUrl} lowQuality={lowQuality} />;

  // children are rendered by the page layout around the canvas, not inside it
  void children;
}
