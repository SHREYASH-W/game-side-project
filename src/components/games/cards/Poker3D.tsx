'use client';

import { useMemo, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { Card3D } from './Card3D';
import { CardTable3D, POKER_TABLE_URL } from './CardTable3D';
import { RouletteChip3D, CHIP_STACK_STEP } from '@/components/games/roulette/RouletteChip3D';
import { type PokerSeat, type PokerTableState } from '@/hooks/use-table-socket';
import { detectLowQuality } from '@/components/games/roulette/Roulette3D';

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

function TableContents({
  tableState,
  viewerSeat,
  isMyTurn,
  canCheck,
  callAmount,
  onFold,
  onCheck,
  onCall,
  onBetRaise,
  betAmount,
  setBetAmount,
  lowQuality,
}: {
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
  lowQuality: boolean;
}) {
  const { size } = useThree();
  const aspect = size.width / Math.max(size.height, 1);

  const seats = tableState?.seats ?? new Array(6).fill(null);
  const community = tableState?.community ?? [];
  const pot = Object.values(tableState?.potContributions ?? {}).reduce((a, b) => a + b, 0);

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
    </>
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

export function Poker3D({
  tableState,
  viewerSeat,
  isMyTurn,
  canCheck,
  callAmount,
  onFold,
  onCheck,
  onCall,
  onBetRaise,
  betAmount,
  setBetAmount,
  lowQuality = false,
}: {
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
}) {
  const [low] = useState(() => lowQuality || detectLowQuality());
  const [error, setError] = useState<string | null>(null);

  const glConfig = {
    antialias: !low,
    alpha: false,
    powerPreference: 'high-performance' as const,
  };

  return (
    <div className="relative h-[560px] w-full rounded-2xl border border-gold/25 bg-[#0a070b] overflow-hidden shadow-2xl">
      <Canvas
        shadows={low ? false : 'soft'}
        dpr={low ? [1, 1.25] : [1, 1.75]}
        camera={{ fov: 36, near: 0.1, far: 80, position: [0, 1.8, 2.8] }}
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
          tableState={tableState}
          viewerSeat={viewerSeat}
          isMyTurn={isMyTurn}
          canCheck={canCheck}
          callAmount={callAmount}
          onFold={onFold}
          onCheck={onCheck}
          onCall={onCall}
          onBetRaise={onBetRaise}
          betAmount={betAmount}
          setBetAmount={setBetAmount}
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
