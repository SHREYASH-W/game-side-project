'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

import { Card3D, CARD_W, CARD_H } from './Card3D';
import { CardTable3D, BLACKJACK_TABLE_URL } from './CardTable3D';
import { RouletteChip3D, CHIP_STACK_STEP } from '@/components/games/roulette/RouletteChip3D';
import { detectLowQuality } from '@/components/games/roulette/Roulette3D';

function chipHash(key: string, i: number): number {
  let h = 2166136261 ^ i;
  for (let k = 0; k < key.length; k++) {
    h ^= key.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

interface Card {
  suit: string;
  rank: string;
}

interface Blackjack3DProps {
  bet: number;
  chipDenomination: number;
  dealerVisible: Card[];
  playerHands: Card[][];
  phase: 'idle' | 'player' | 'done';
  onPlaceBet: () => void;
  onAddChip: (denom: number) => void;
  lowQuality?: boolean;
}

const DEALER_Y = 0.42;
const PLAYER_Y = -0.42;
const BET_Y = -0.78;
const CARD_SPACING = 0.062;

function cardPos(index: number, baseY: number, handSize: number) {
  const start = -((handSize - 1) * CARD_SPACING) / 2;
  return [start + index * CARD_SPACING, baseY, 0];
}

function TableContents({
  bet,
  chipDenomination,
  dealerVisible,
  playerHands,
  phase,
  lowQuality,
}: {
  bet: number;
  chipDenomination: number;
  dealerVisible: Card[];
  playerHands: Card[][];
  phase: 'idle' | 'player' | 'done';
  lowQuality: boolean;
}) {
  const { size } = useThree();
  const aspect = size.width / Math.max(size.height, 1);

  // Animate dealt cards: new cards pop in
  const dealtRef = useRef<Set<string>>(new Set());

  return (
    <>
      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#fff0d2', '#170d08', 0.55]} />
      <directionalLight
        position={[3, 6, 4]}
        intensity={2.2}
        color="#ffe7c2"
        castShadow
        shadow-mapSize-width={lowQuality ? 512 : 1024}
        shadow-mapSize-height={lowQuality ? 512 : 1024}
      />
      <spotLight position={[-1, 4, 1]} angle={0.6} penumbra={0.8} intensity={40} distance={14} color="#ffdfae" />

      <CardTable3D tableUrl={BLACKJACK_TABLE_URL} lowQuality={lowQuality} />

      {/* Dealer cards */}
      {dealerVisible.map((card, i) => {
        const key = `D${i}-${card.rank}${card.suit}`;
        const already = dealtRef.current.has(key);
        const [x, y, z] = cardPos(i, DEALER_Y, Math.max(dealerVisible.length, 1));
        const delay = already ? 0 : 0.06 * i;
        return (
          <group key={key} position={[x, y, z]}>
            <Card3D rank={card.rank} suit={card.suit} hidden={false} delay={delay} />
          </group>
        );
      })}

      {/* Dealer hole card (face down) during player phase */}
      {phase === 'player' && (
        <group position={[0, DEALER_Y + 0.02, 0.015]}>
          <Card3D hidden delay={0.06 * dealerVisible.length} />
        </group>
      )}

      {/* Player hands */}
      {playerHands.map((hand, hi) => {
        const offsetY = PLAYER_Y + hi * 0.05;
        return hand.map((card, i) => {
          const key = `P${hi}${i}-${card.rank}${card.suit}`;
          const already = dealtRef.current.has(key);
          const [x, y, z] = cardPos(i, offsetY, Math.max(hand.length, 1));
          const delay = already ? 0 : 0.06 * i + 0.1;
          return (
            <group key={key} position={[x, y, z]}>
              <Card3D rank={card.rank} suit={card.suit} hidden={false} delay={delay} />
            </group>
          );
        });
      })}

      {/* Bet chips in front of player */}
      {bet > 0 && (
        <group position={[0, BET_Y, 0]}>
          {(() => {
            const chips: number[] = [];
            let remaining = bet;
            const denoms = [1000, 500, 100, 50, 25, 10, 5, 1];
            for (const d of denoms) {
              while (remaining >= d) { chips.push(d); remaining -= d; }
            }
            return chips.map((d, i) => {
              const jx = (chipHash(`bet-${i}`, i * 2) - 0.5) * 0.006;
              const jz = (chipHash(`bet-${i}`, i * 2 + 1) - 0.5) * 0.006;
              return (
                <RouletteChip3D
                  key={`bet-${i}-${d}`}
                  denomination={d}
                  x={jx}
                  y={CHIP_STACK_STEP * i}
                  z={jz}
                  rotationY={chipHash(`bet-${i}`, i + 100) * Math.PI * 2}
                />
              );
            });
          })()}
        </group>
      )}

      <OrbitControls
        makeDefault
        target={[0, 0.1, 0]}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.5}
        zoomSpeed={0.7}
        minDistance={1.2}
        maxDistance={6}
        minPolarAngle={0.4}
        maxPolarAngle={1.1}
        minAzimuthAngle={-0.4}
        maxAzimuthAngle={0.4}
      />
    </>
  );
}

export function Blackjack3D({
  bet,
  chipDenomination,
  dealerVisible,
  playerHands,
  phase,
  onPlaceBet,
  onAddChip,
  lowQuality = false,
}: Blackjack3DProps) {
  const [low] = useState(() => lowQuality || detectLowQuality());
  const [error, setError] = useState<string | null>(null);

  const glConfig = {
    antialias: !low,
    alpha: false,
    powerPreference: 'high-performance' as const,
  };

  return (
    <div className="relative h-[520px] w-full rounded-2xl border border-gold/25 bg-[#0a070b] overflow-hidden shadow-2xl">
      <Canvas
        shadows={low ? false : 'soft'}
        dpr={low ? [1, 1.25] : [1, 1.75]}
        camera={{ fov: 36, near: 0.1, far: 80, position: [0, 1.6, 2.6] }}
        gl={glConfig}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
        onError={() => setError('3D scene failed to load')}
        style={{ touchAction: 'none' }}
      >
        <TableContents
          bet={bet}
          chipDenomination={chipDenomination}
          dealerVisible={dealerVisible}
          playerHands={playerHands}
          phase={phase}
          lowQuality={low}
        />
      </Canvas>

      {error && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-8 text-center bg-black/80 backdrop-blur-sm">
          <p className="text-sm font-semibold text-red-400 mb-2">3D table could not be loaded</p>
          <p className="text-xs text-white/50 max-w-xs">
            {error}
            <br />
            Check your connection and reload the page.
          </p>
        </div>
      )}
    </div>
  );
}
