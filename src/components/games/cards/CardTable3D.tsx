'use client';

import { useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

export const BLACKJACK_TABLE_URL = '/models/cards/blackjack-table.glb';
export const POKER_TABLE_URL = '/models/cards/poker-table.glb';

/** Baked-in decorative chips and cards on the table GLBs — we render our own
 *  procedural chips/cards on the measured felt surface instead. */
const HIDDEN_MATERIALS = new Set([
  'Chip_Red',
  'Chip_Blue',
  'Chip_Green',
  'Chip_Black',
  'Chip_Purple',
  'Chip_White',
  'Chip_White_Stack',
  'Card_Face',
  'Card_Back',
]);

export function CardTable3D({
  tableUrl,
  lowQuality = false,
}: {
  tableUrl: string;
  lowQuality?: boolean;
}) {
  const gltf = useGLTF(tableUrl);

  const table = useMemo(() => {
    const root = gltf.scene.clone(true);
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const names = materials.map((m) => m?.name ?? '');
      if (names.some((name) => HIDDEN_MATERIALS.has(name))) {
        mesh.visible = false;
        return;
      }
      mesh.castShadow = !lowQuality;
      mesh.receiveShadow = true;
    });
    return root;
  }, [gltf, lowQuality]);

  return <primitive object={table} />;
}

useGLTF.preload(BLACKJACK_TABLE_URL);
useGLTF.preload(POKER_TABLE_URL);
