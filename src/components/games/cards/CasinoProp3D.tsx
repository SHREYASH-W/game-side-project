'use client';

import { useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

export const CARD_SHOE_URL = '/models/cards/card-shoe-and-cards.glb';
export const CHIP_STACKS_URL = '/models/casino/chip-stacks.glb';

export function CasinoProp3D({
  url,
  position,
  width = 0.28,
  rotationY = 0,
}: {
  url: string;
  position: [number, number, number];
  width?: number;
  rotationY?: number;
}) {
  const gltf = useGLTF(url);
  const prop = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    const bounds = new THREE.Box3().setFromObject(clone);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = width / Math.max(size.x, size.z, 0.01);
    clone.scale.setScalar(scale);
    clone.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    return clone;
  }, [gltf.scene, width]);

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <primitive object={prop} />
    </group>
  );
}

useGLTF.preload(CARD_SHOE_URL);
useGLTF.preload(CHIP_STACKS_URL);
