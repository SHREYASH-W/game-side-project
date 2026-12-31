'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { Card3D, CARD_W, CARD_H } from './Card3D';
import { CardTable3D, BLACKJACK_TABLE_URL } from './CardTable3D';
import { RouletteChip3D, CHIP_STACK_STEP } from '@/components/games/roulette/RouletteChip3D';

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
  const { size } = useThree();
  const aspect = size.width / Math.max(size.height, 1);

  // Animate dealt cards: new cards pop in
  const dealtRef = useRef<Set<string>>(new Set());

  return (
    <group>
      <CardTable3D tableUrl={BLACKJACK_TABLE_URL} lowQuality={lowQuality} />

      {/* Dealer cards */}
      {dealerVisible.map((card, i) => {
        const key = `D${i}-${card.rank}${card.suit}`;
        const already = dealtRef.current.has(key);
        const [x, y, z] = cardPos(i, DEALER_Y, Math.max(dealerVisible.length, 1));
        const [x2, y2, z2] = cardPos(i, DEALER_Y + 0.02, Math.max(dealerVisible.length, 1));
        const delay = already ? 0 : 0.06 * i;
        return (
          <group key={key} position={[x, y, z]} rotation={[0, 0, 0]}>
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
        const offsetY = PLAYER_Y + hi * 0.05; // slight offset for split hands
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
          {/* Simple stack: render bet as count of denom chips centered */}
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
    </group>
  );
}
