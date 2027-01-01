'use client';

import { Suspense, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

import { Card3D } from './Card3D';
import { CardTable3D, BLACKJACK_TABLE_URL } from './CardTable3D';
import { CasinoProp3D, CARD_SHOE_URL, CHIP_STACKS_URL } from './CasinoProp3D';
import {
  RouletteChip3D,
  CHIP_HEIGHT,
  CHIP_STACK_STEP,
} from '@/components/games/roulette/RouletteChip3D';
import {
  CameraRig3D,
  CasinoFloor,
  SceneErrorBoundary,
  SceneLights3D,
  SceneProgressOverlay,
} from '@/components/games/Scene3DHelpers';
import { detectLowQuality } from '@/components/games/three-utils';

interface Card {
  suit: string;
  rank: string;
}

export interface Blackjack3DProps {
  /** Total amount wagered on the table (shows as a chip stack). */
  bet: number;
  /** Optional exact chip breakdown selected by the player. */
  chipBreakdown?: number[];
  dealerVisible: Card[];
  playerHands: Card[][];
  phase: 'idle' | 'player' | 'done';
  activeHandIndex?: number;
  lowQuality?: boolean;
}

// Measured from public/models/cards/blackjack-table.glb
const FELT_Y = 0.806;
const CARD_Y = FELT_Y + 0.0018;
const CHIP_Y = FELT_Y + 0.0008 + CHIP_HEIGHT / 2;
const DEALER_Z = -0.12;
const PLAYER_Z = 0.34;
const BET_Z = 0.6;

const DEALER_SLOT_STEP = 0.125;
const PLAYER_CARD_STEP = 0.078;
const CAMERA_TARGET: [number, number, number] = [0, 0.82, 0.22];

function chipHash(key: string, i: number): number {
  let h = 2166136261 ^ i;
  for (let k = 0; k < key.length; k++) {
    h ^= key.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function breakIntoChips(amount: number): number[] {
  const chips: number[] = [];
  let remaining = Math.max(0, Math.floor(amount));
  const denominations = [1000, 500, 100, 50, 25, 10, 5, 1];
  for (const d of denominations) {
    while (remaining >= d) {
      chips.push(d);
      remaining -= d;
      if (chips.length >= 60) return chips;
    }
  }
  return chips;
}

function TableContents({
  bet,
  chipBreakdown,
  dealerVisible,
  playerHands,
  phase,
  activeHandIndex,
  lowQuality,
}: {
  bet: number;
  chipBreakdown?: number[];
  dealerVisible: Card[];
  playerHands: Card[][];
  phase: 'idle' | 'player' | 'done';
  activeHandIndex: number;
  lowQuality: boolean;
}) {
  const chips = useMemo(() => {
    if (
      chipBreakdown &&
      chipBreakdown.length > 0 &&
      chipBreakdown.reduce((sum, chip) => sum + chip, 0) === Math.floor(bet)
    ) {
      return chipBreakdown;
    }
    return breakIntoChips(bet);
  }, [bet, chipBreakdown]);

  const hiddenDealerSlots = phase === 'player' ? 1 : 0;
  const dealerSlotCount = dealerVisible.length + hiddenDealerSlots;
  const dealerStartX = -((dealerSlotCount - 1) * DEALER_SLOT_STEP) / 2;

  const handCount = playerHands.length;
  const handSpread = handCount <= 1 ? 0 : Math.min(0.62, 1.8 / handCount);

  return (
    <>
      <CameraRig3D target={CAMERA_TARGET} halfWidth={1.4} halfHeight={1.0} elevation={48} />
      <color attach="background" args={['#0a0709']} />
      <fog attach="fog" args={['#0a0709', 6, 16]} />

      <SceneLights3D lowQuality={lowQuality} />
      <CasinoFloor />
      <CardTable3D tableUrl={BLACKJACK_TABLE_URL} lowQuality={lowQuality} />
      <CasinoProp3D url={CARD_SHOE_URL} position={[-0.92, FELT_Y, -0.31]} width={0.3} rotationY={Math.PI / 2} />
      <CasinoProp3D url={CHIP_STACKS_URL} position={[0.94, FELT_Y, -0.3]} width={0.3} rotationY={-Math.PI / 8} />

      {/* Dealer cards */}
      {dealerVisible.map((card, i) => (
        <group
          key={`D${i}-${card.rank}${card.suit}`}
          position={[dealerStartX + i * DEALER_SLOT_STEP, CARD_Y, DEALER_Z]}
        >
          <Card3D rank={card.rank} suit={card.suit} delay={i * 0.05} />
        </group>
      ))}
      {phase === 'player' && (
        <group
          position={[
            dealerStartX + dealerVisible.length * DEALER_SLOT_STEP,
            CARD_Y,
            DEALER_Z,
          ]}
        >
          <Card3D hidden delay={0.1} />
        </group>
      )}

      {/* Player hands (side by side after a split) */}
      {playerHands.map((hand, hi) => {
        const centerX = (hi - (handCount - 1) / 2) * handSpread;
        const startX = -((hand.length - 1) * PLAYER_CARD_STEP) / 2;
        const isActive = phase === 'player' && hi === activeHandIndex;
        return (
          <group key={`hand-${hi}`}>
            {isActive && (
              <group position={[centerX, FELT_Y + 0.0012, PLAYER_Z]}>
                <mesh rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.17, 0.188, 48]} />
                  <meshBasicMaterial color="#e2bf6a" transparent opacity={0.85} depthWrite={false} />
                </mesh>
                <mesh rotation={[-Math.PI / 2, 0.2, 0]}>
                  <circleGeometry args={[0.17, 48]} />
                  <meshBasicMaterial color="#e2bf6a" transparent opacity={0.1} depthWrite={false} />
                </mesh>
              </group>
            )}
            {hand.map((card, i) => (
              <group
                key={`${hi}-${i}-${card.rank}${card.suit}`}
                position={[
                  centerX + startX + i * PLAYER_CARD_STEP,
                  CARD_Y + i * 0.0004,
                  PLAYER_Z,
                ]}
              >
                <Card3D
                  rank={card.rank}
                  suit={card.suit}
                  delay={Math.min(0.45, (hi * 2 + i) * 0.04)}
                />
              </group>
            ))}
          </group>
        );
      })}

      {/* Bet chips in front of the player */}
      {chips.length > 0 && (
        <group position={[0, CHIP_Y, BET_Z]}>
          {chips.map((denomination, i) => {
            const jx = (chipHash('bj-bet', i * 2) - 0.5) * 0.008;
            const jz = (chipHash('bj-bet', i * 2 + 1) - 0.5) * 0.008;
            return (
              <RouletteChip3D
                key={`bet-${i}-${denomination}`}
                denomination={denomination}
                x={jx}
                y={0}
                z={jz}
                stackIndex={i}
                rotationY={chipHash('bj-bet', i + 100) * Math.PI * 2}
              />
            );
          })}
        </group>
      )}

      <OrbitControls
        makeDefault
        target={[CAMERA_TARGET[0], CAMERA_TARGET[1], CAMERA_TARGET[2]]}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.5}
        zoomSpeed={0.7}
        minDistance={1.8}
        maxDistance={7.5}
        minPolarAngle={0.35}
        maxPolarAngle={1.15}
        minAzimuthAngle={-0.5}
        maxAzimuthAngle={0.5}
      />
    </>
  );
}

export function Blackjack3D({
  bet,
  chipBreakdown,
  dealerVisible,
  playerHands,
  phase,
  activeHandIndex = 0,
  lowQuality,
}: Blackjack3DProps) {
  const [detectedLow] = useState(() => lowQuality ?? detectLowQuality());

  return (
    <div className="relative h-[430px] w-full overflow-hidden rounded-2xl border border-gold/25 bg-[radial-gradient(ellipse_at_50%_20%,#2a1710_0%,#0b0607_65%)] shadow-2xl sm:h-[500px] lg:h-[560px]">
      <SceneErrorBoundary>
        <Canvas
          shadows={detectedLow ? false : 'soft'}
          dpr={detectedLow ? [1, 1.25] : [1, 1.75]}
          camera={{ fov: 36, near: 0.1, far: 80, position: [0, 3.1, 2.3] }}
          gl={{
            antialias: !detectedLow,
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
            <TableContents
              bet={bet}
              chipBreakdown={chipBreakdown}
              dealerVisible={dealerVisible}
              playerHands={playerHands}
              phase={phase}
              activeHandIndex={activeHandIndex}
              lowQuality={detectedLow}
            />
          </Suspense>
        </Canvas>
      </SceneErrorBoundary>

      <SceneProgressOverlay />

      {/* Subtle bottom vignette for HUD legibility */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/50 to-transparent" />
    </div>
  );
}


