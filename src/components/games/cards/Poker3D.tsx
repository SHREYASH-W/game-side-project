'use client';

import { useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { Card3D } from './Card3D';
import { CardTable3D, POKER_TABLE_URL } from './CardTable3D';
import { RouletteChip3D, CHIP_STACK_STEP } from '@/components/games/roulette/RouletteChip3D';
import { type PokerSeat, type PokerTableState } from '@/hooks/use-table-socket';

function chipHash(key: string, i: number): number {
  let h = 2166136261 ^ i;
  for (let k = 0; k < key.length; k++) {
    h ^= key.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

const SEATS: Array<{ x: number; z: number; rotationY: number }> = [
  { x: 0, z: -0.95, rotationY: 0 },
  { x: 0.78, z: -0.55, rotationY: Math.PI / 4 },
  { x: 1.0, z: 0, rotationY: Math.PI / 2 },
  { x: 0.78, z: 0.55, rotationY: 3 * Math.PI / 4 },
  { x: -0.78, z: 0.55, rotationY: -3 * Math.PI / 4 },
  { x: -1.0, z: 0, rotationY: -Math.PI / 2 },
];

const CARD_SPACING = 0.05;
const HOLE_OFFSET = 0.035;

interface Poker3DProps {
  tableState: PokerTableState | null;
  viewerSeat: PokerSeat | null;
  isMyTurn: boolean;
  canCheck: boolean;
  callAmount: number;
  onFold: () => void;
  onCheck: () => void;
  onCall: () => void;
  onBetRaise: (amount: number) => void;
  betAmount: number;
  setBetAmount: (v: number) => void;
  lowQuality?: boolean;
}

function chipStack({ credits, x, z, yOffset = 0, prefix = '' }: {
  credits: number; x: number; z: number; yOffset?: number; prefix?: string;
}) {
  const chips: number[] = [];
  let remaining = credits;
  const denoms = [1000, 500, 100, 50, 25, 10, 5, 1];
  for (const d of denoms) {
    while (remaining >= d) { chips.push(d); remaining -= d; }
  }
  return chips.map((d, i) => {
    const jx = x + (chipHash(`${prefix}${i}`, i * 2) - 0.5) * 0.008;
    const jz = z + (chipHash(`${prefix}${i}`, i * 2 + 1) - 0.5) * 0.008;
    return (
      <RouletteChip3D
        key={`${prefix}${i}-${d}`}
        denomination={d}
        x={jx}
        y={CHIP_STACK_STEP * i + yOffset}
        z={jz}
        rotationY={chipHash(`${prefix}${i}`, i + 100) * Math.PI * 2}
      />
    );
  });
}

export function Poker3D({
  tableState,
  viewerSeat,
  isMyTurn,
  canCheck,
  callAmount,
  onFold,
  onCheck,
  onBetRaise,
  betAmount,
  setBetAmount,
  lowQuality = false,
}: Poker3DProps) {
  const { size } = useThree();
  const aspect = size.width / Math.max(size.height, 1);

  const seats = tableState?.seats ?? new Array(6).fill(null);
  const community = tableState?.community ?? [];
  const pot = Object.values(tableState?.potContributions ?? {}).reduce((a, b) => a + b, 0);

  return (
    <group>
      <CardTable3D tableUrl={POKER_TABLE_URL} lowQuality={lowQuality} />

      {/* Pot / center chips */}
      {pot > 0 && (
        <group position={[0, 0.02, 0]}>
          {chipStack({ credits: pot, x: 0, z: 0, yOffset: 0, prefix: 'pot' })}
        </group>
      )}

      {/* Community cards (center) */}
      {community.map((card, i) => (
        <group
          key={i}
          position={[
            i * CARD_SPACING - ((community.length - 1) * CARD_SPACING) / 2,
            0.18,
            0,
          ]}
        >
          <Card3D rank={card.rank} suit={card.suit} hidden={false} delay={i * 0.05} />
        </group>
      ))}

      {/* Seats + hole cards + seat chips */}
      {seats.map((seat, i) => {
        const pos = SEATS[i];
        if (!seat) return null;
        const isViewer = seat.userId === viewerSeat?.userId;
        const holeCards = seat.holeCards ?? null;
        const folded = seat.folded;
        return (
          <group key={i} position={[pos.x, 0, pos.z]} rotation={[0, pos.rotationY, 0]}>
            {/* Seat chips (bet in front of seat) */}
            {(tableState?.potContributions[seat.userId] ?? 0) > 0 && (
              <group position={[0, 0.01, -0.08]}>
                {chipStack({
                  credits: Math.max(0, tableState?.potContributions[seat.userId] ?? 0),
                  x: 0,
                  z: -0.08,
                  yOffset: 0,
                  prefix: `seat${i}`,
                })}
              </group>
            )}

            {/* Hole cards (2 per seat) */}
            {holeCards ? (
              holeCards.map((card: { rank: number; suit: string }, ci: number) => (
                <group
                  key={ci}
                  position={[
                    (ci - 0.5) * CARD_SPACING,
                    HOLE_OFFSET,
                    isViewer ? 0.03 : -0.03,
                  ]}
                  rotation={[0, isViewer ? 0 : Math.PI, 0]}
                >
                  <Card3D
                    rank={isViewer ? card.rank : 0}
                    suit={isViewer ? card.suit : 'S'}
                    hidden={!isViewer}
                    delay={ci * 0.04}
                  />
                </group>
              ))
            ) : (
              <>
                <group position={[-CARD_SPACING / 2, HOLE_OFFSET, 0]}>
                  <Card3D hidden delay={0.04} />
                </group>
                <group position={[CARD_SPACING / 2, HOLE_OFFSET, 0]}>
                  <Card3D hidden delay={0.08} />
                </group>
              </>
            )}

            {/* Seat label (name + stack) above the seat */}
            <group position={[0, 0.22, 0]}>
              <SeatLabel text={`${seat.username}\n${seat.stack.toLocaleString()} cr`} folded={folded} isViewer={isViewer} />
            </group>
          </group>
        );
      })}
    </group>
  );
}

/** Billboard seat label. */
function SeatLabel({ text, folded, isViewer }: { text: string; folded: boolean; isViewer: boolean }) {
  const [name, stack] = text.split('\n');
  const canvasSize = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvasSize, canvasSize);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, canvasSize, canvasSize);
  ctx.strokeStyle = isViewer ? '#c9a84c' : '#ffffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, canvasSize - 8, canvasSize - 8);
  ctx.fillStyle = isViewer ? '#c9a84c' : '#ffffff';
  ctx.font = 'bold 26px Georgia';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name ?? '', canvasSize / 2, canvasSize / 2 - 12);
  ctx.font = '20px Georgia';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(stack ?? '', canvasSize / 2, canvasSize / 2 + 18);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return (
    <sprite>
      <spriteMaterial map={tex} transparent opacity={folded ? 0.45 : 1} />
    </sprite>
  );
}
