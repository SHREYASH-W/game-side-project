'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

import { Card3D } from './Card3D';
import { CardTable3D, POKER_TABLE_URL } from './CardTable3D';
import {
  RouletteChip3D,
  CHIP_HEIGHT,
} from '@/components/games/roulette/RouletteChip3D';
import type { PokerTableState } from '@/hooks/use-table-socket';
import {
  CameraRig3D,
  CasinoFloor,
  SceneErrorBoundary,
  SceneLights3D,
  SceneProgressOverlay,
} from '@/components/games/Scene3DHelpers';
import { detectLowQuality } from '@/components/games/three-utils';

// Measured from public/models/cards/poker-table.glb
const FELT_Y = 0.766;
const CARD_Y = FELT_Y + 0.0018;
const CHIP_Y = FELT_Y + 0.0008 + CHIP_HEIGHT / 2;

// Play-surface layout (all on the felt, which spans x ±1.2 and z ±0.58)
const CARD_STEP = 0.132; // community cards side by side
const HOLE_STEP = 0.084; // slight overlap for two hole cards
const HOLE_RING_X = 0.94;
const HOLE_RING_Z = 0.41;
const BET_RING_X = 0.68;
const BET_RING_Z = 0.27;
const LABEL_RING_X = 1.42;
const LABEL_RING_Z = 0.82;
const LABEL_Y = 1.02;
const COMMUNITY_Z = -0.02;
const POT_Z = 0.17;

const CAMERA_TARGET: [number, number, number] = [0, 0.8, 0.06];
const DENOMINATIONS = [1000, 500, 100, 50, 25, 10, 5, 1];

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
  for (const d of DENOMINATIONS) {
    while (remaining >= d) {
      chips.push(d);
      remaining -= d;
      if (chips.length >= 40) return chips;
    }
  }
  return chips;
}

/** Seat angle around the table: the viewer's seat is always at the bottom. */
function seatAngle(seatIdx: number, viewerIdx: number, seatCount: number): number {
  return Math.PI / 2 - ((seatIdx - viewerIdx) * Math.PI * 2) / Math.max(seatCount, 2);
}

function ChipStack({
  credits,
  x,
  z,
  prefix,
}: {
  credits: number;
  x: number;
  z: number;
  prefix: string;
}) {
  const chips = useMemo(() => breakIntoChips(credits), [credits]);
  if (chips.length === 0) return null;
  return (
    <group position={[x, CHIP_Y, z]}>
      {chips.map((denomination, i) => (
        <RouletteChip3D
          key={`${prefix}-${i}-${denomination}`}
          denomination={denomination}
          x={(chipHash(prefix, i * 2) - 0.5) * 0.006}
          y={0}
          z={(chipHash(prefix, i * 2 + 1) - 0.5) * 0.006}
          stackIndex={i}
          rotationY={chipHash(prefix, i + 100) * Math.PI * 2}
        />
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Dealer button marker
// ---------------------------------------------------------------------------

let dealerButtonTexture: THREE.CanvasTexture | null = null;
function getDealerButtonTexture(): THREE.CanvasTexture {
  if (dealerButtonTexture) return dealerButtonTexture;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  ctx.fillStyle = '#f5f1e3';
  ctx.beginPath();
  ctx.arc(c, c, c - 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#c9a84c';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(c, c, c - 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#1c1a16';
  ctx.font = '800 72px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('D', c, c + 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  dealerButtonTexture = tex;
  return tex;
}

function DealerButton({ x, z }: { x: number; z: number }) {
  const tex = getDealerButtonTexture();
  return (
    <group position={[x, FELT_Y, z]}>
      <mesh position={[0, 0.008, 0]} castShadow>
        <cylinderGeometry args={[0.046, 0.046, 0.016, 28]} />
        <meshStandardMaterial color="#f2efe4" roughness={0.45} metalness={0.05} />
      </mesh>
      <mesh position={[0, 0.0168, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.044, 28]} />
        <meshBasicMaterial map={tex} transparent />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Billboard seat label (cached canvas texture per unique label content)
// ---------------------------------------------------------------------------

function roundedRect(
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

function truncateName(name: string): string {
  return name.length > 13 ? `${name.slice(0, 12)}…` : name;
}

function SeatLabel3D({
  username,
  stack,
  isViewer,
  isDealer,
  folded,
  allIn,
  isTurn,
  isWinner,
}: {
  username: string;
  stack: number;
  isViewer: boolean;
  isDealer: boolean;
  folded: boolean;
  allIn: boolean;
  isTurn: boolean;
  isWinner: boolean;
}) {
  const texture = useMemo(() => {
    const w = 512;
    const h = 148;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    roundedRect(ctx, 6, 6, w - 12, h - 12, 32);
    ctx.fillStyle = 'rgba(7, 8, 12, 0.82)';
    ctx.fill();
    if (isWinner || isTurn) {
      ctx.strokeStyle = '#f0c75e';
      ctx.lineWidth = 7;
    } else if (isViewer) {
      ctx.strokeStyle = 'rgba(201, 168, 76, 0.75)';
      ctx.lineWidth = 5;
    } else {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 3;
    }
    roundedRect(ctx, 6, 6, w - 12, h - 12, 32);
    ctx.stroke();

    // Ensure badges fit on the right side
    const hasDealerBadge = isDealer;
    const rightPad = hasDealerBadge ? 104 : 34;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = folded ? 'rgba(255,255,255,0.42)' : '#ffffff';
    ctx.font = '700 42px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.fillText(truncateName(username), 34, 52, w - 34 - rightPad);

    ctx.fillStyle = folded ? 'rgba(226,191,106,0.45)' : '#e2bf6a';
    ctx.font = '700 34px "Segoe UI", system-ui, -apple-system, sans-serif';
    ctx.fillText(`${stack.toLocaleString('en-US')} cr`, 34, 102, w - 34 - rightPad);

    if (hasDealerBadge) {
      const cx = w - 62;
      const cy = h / 2;
      ctx.fillStyle = '#e2bf6a';
      ctx.beginPath();
      ctx.arc(cx, cy, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#191510';
      ctx.font = '800 46px Georgia, "Times New Roman", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('D', cx, cy + 3);
    }

    // Corner status tag
    const tag = allIn ? 'ALL-IN' : folded ? 'FOLDED' : isWinner ? 'WINNER' : isViewer ? 'YOU' : '';
    if (tag) {
      ctx.font = '800 22px "Segoe UI", system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = allIn
        ? '#fca5a5'
        : isWinner
          ? '#f0c75e'
          : folded
            ? 'rgba(255,255,255,0.45)'
            : '#e2bf6a';
      ctx.fillText(tag, w - 30, 22, 140);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }, [username, stack, isViewer, isDealer, folded, allIn, isTurn, isWinner]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <sprite position={[0, LABEL_Y, 0]} scale={[0.56, 0.162, 1]}>
      <spriteMaterial
        map={texture}
        transparent
        depthWrite={false}
        opacity={folded ? 0.6 : 1}
      />
    </sprite>
  );
}

// ---------------------------------------------------------------------------
// Scene contents
// ---------------------------------------------------------------------------

function TableContents({
  tableState,
  lowQuality,
}: {
  tableState: PokerTableState | null;
  lowQuality: boolean;
}) {
  const seats = tableState?.seats ?? [];
  const seatCount = Math.max(seats.length, tableState?.maxSeats ?? 6);
  const viewerIdx =
    typeof tableState?.viewerSeatIndex === 'number' ? tableState.viewerSeatIndex : 0;

  const community = tableState?.community ?? [];
  const phase = tableState?.phase ?? 'waiting';
  const activePhase =
    phase === 'preflop' || phase === 'flop' || phase === 'turn' || phase === 'river';
  const isShowdown = phase === 'showdown';

  const streetContributions = tableState?.streetContributions ?? {};
  const streetTotal = Object.values(streetContributions).reduce((sum, n) => sum + n, 0);
  const fallbackPot = Object.values(tableState?.potContributions ?? {}).reduce(
    (sum, n) => sum + n,
    0,
  );
  const potTotal = tableState?.potTotal ?? fallbackPot;
  const collectedPot = Math.max(0, potTotal - (activePhase ? streetTotal : 0));

  const winnerIds = useMemo(() => {
    const ids = new Set<string>();
    if (!isShowdown) return ids;
    for (const pot of tableState?.lastShowdownResult?.pots ?? []) {
      for (const id of pot.winnerIds) ids.add(id);
    }
    return ids;
  }, [isShowdown, tableState?.lastShowdownResult]);

  const communityStartX = -((community.length - 1) * CARD_STEP) / 2;

  return (
    <>
      <CameraRig3D target={CAMERA_TARGET} halfWidth={1.45} halfHeight={0.95} elevation={50} />
      <color attach="background" args={['#0a0709']} />
      <fog attach="fog" args={['#0a0709', 6, 18]} />

      <SceneLights3D lowQuality={lowQuality} />
      <CasinoFloor />
      <CardTable3D tableUrl={POKER_TABLE_URL} lowQuality={lowQuality} />

      {/* Collected pot chips */}
      {collectedPot > 0 && <ChipStack credits={collectedPot} x={0} z={POT_Z} prefix="pot" />}

      {/* Community cards */}
      {community.map((card, i) => (
        <group
          key={`C${i}-${card.rank}${card.suit}`}
          position={[communityStartX + i * CARD_STEP, CARD_Y + i * 0.0003, COMMUNITY_Z]}
        >
          <Card3D rank={card.rank} suit={card.suit} delay={i * 0.05} />
        </group>
      ))}

      {/* Seats */}
      {seats.map((seat, i) => {
        if (!seat) return null;
        const theta = seatAngle(i, viewerIdx, seatCount);
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);

        const holeX = HOLE_RING_X * cos;
        const holeZ = HOLE_RING_Z * sin;
        const cardRotationY = Math.PI / 2 - theta;
        const tangentX = -sin;
        const tangentZ = cos;

        const isViewer = i === viewerIdx || seat.userId === tableState?.viewerUserId;
        const isTurn = activePhase && tableState?.currentPlayerIndex === seat.seatIndex;
        const isWinner = winnerIds.has(seat.userId);

        const cards = seat.holeCards;
        const activeCards = !seat.folded && (cards?.length || activePhase);
        const cardModel = cards && cards.length > 0 ? cards : [null, null];

        // Street bet chips in front of the seat
        const streetBet = streetContributions[seat.userId] ?? 0;
        const betX = BET_RING_X * cos;
        const betZ = BET_RING_Z * sin;

        // Seat label anchored on the rail outside the felt
        const labelX = LABEL_RING_X * cos;
        const labelZ = LABEL_RING_Z * sin;

        return (
          <group key={seat.userId}>
            {/* Seat label billboard */}
            <group position={[labelX, 0, labelZ]}>
              <SeatLabel3D
                username={seat.username}
                stack={seat.stack}
                isViewer={isViewer}
                isDealer={tableState?.dealerButton === seat.seatIndex}
                folded={seat.folded}
                allIn={seat.allIn}
                isTurn={Boolean(isTurn)}
                isWinner={isWinner}
              />
            </group>

            {/* Winner highlight ring under the seat's cards */}
            {isWinner && (
              <mesh position={[holeX, FELT_Y + 0.001, holeZ]} rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.15, 0.172, 40]} />
                <meshBasicMaterial color="#f0c75e" transparent opacity={0.9} depthWrite={false} />
              </mesh>
            )}

            {/* Turn indicator ring */}
            {isTurn && (
              <mesh
                position={[holeX, FELT_Y + 0.0011, holeZ]}
                rotation={[-Math.PI / 2, 0, 0]}
              >
                <ringGeometry args={[0.15, 0.165, 40]} />
                <meshBasicMaterial
                  color="#f0c75e"
                  transparent
                  opacity={0.45}
                  depthWrite={false}
                />
              </mesh>
            )}

            {/* Street bet chips */}
            {streetBet > 0 && (
              <ChipStack credits={streetBet} x={betX} z={betZ} prefix={`seat-${seat.seatIndex}`} />
            )}

            {/* Hole cards */}
            {Boolean(activeCards) &&
              cardModel.map((card, ci) => {
                const faceDown = card ? !isViewer && !isShowdown : true;
                const offset = (ci - (cardModel.length - 1) / 2) * HOLE_STEP;
                return (
                  <group
                    key={`hole-${ci}-${card ? `${card.rank}${card.suit}` : 'back'}`}
                    position={[
                      holeX + tangentX * offset,
                      CARD_Y + ci * 0.0004,
                      holeZ + tangentZ * offset,
                    ]}
                  >
                    <Card3D
                      rank={faceDown ? undefined : card?.rank}
                      suit={faceDown ? undefined : card?.suit}
                      hidden={faceDown}
                      rotationY={cardRotationY}
                      delay={ci * 0.04}
                    />
                  </group>
                );
              })}
          </group>
        );
      })}

      {/* Dealer button */}
      {typeof tableState?.dealerButton === 'number' &&
        seats[tableState.dealerButton] && (() => {
          const theta = seatAngle(tableState.dealerButton, viewerIdx, seatCount);
          const cos = Math.cos(theta);
          const sin = Math.sin(theta);
          const betX = BET_RING_X * cos;
          const betZ = BET_RING_Z * sin;
          // Offset perpendicular to the radius so it sits beside the bet chips
          const x = betX - sin * 0.15;
          const z = betZ + cos * 0.15;
          return <DealerButton x={x} z={z} />;
        })()}

      <OrbitControls
        makeDefault
        target={[CAMERA_TARGET[0], CAMERA_TARGET[1], CAMERA_TARGET[2]]}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        rotateSpeed={0.5}
        zoomSpeed={0.7}
        minDistance={1.7}
        maxDistance={8}
        minPolarAngle={0.35}
        maxPolarAngle={1.15}
        minAzimuthAngle={-0.55}
        maxAzimuthAngle={0.55}
      />
    </>
  );
}

export interface Poker3DProps {
  tableState: PokerTableState | null;
  lowQuality?: boolean;
}

export function Poker3D({ tableState, lowQuality }: Poker3DProps) {
  const [detectedLow] = useState(() => lowQuality ?? detectLowQuality());

  return (
    <div className="relative h-[430px] w-full overflow-hidden rounded-2xl border border-gold/25 bg-[radial-gradient(ellipse_at_50%_20%,#2a1710_0%,#0b0607_65%)] shadow-2xl sm:h-[500px] lg:h-[560px]">
      <SceneErrorBoundary>
        <Canvas
          shadows={detectedLow ? false : 'soft'}
          dpr={detectedLow ? [1, 1.25] : [1, 1.75]}
          camera={{ fov: 36, near: 0.1, far: 80, position: [0, 3.0, 2.0] }}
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
            <TableContents tableState={tableState} lowQuality={detectedLow} />
          </Suspense>
        </Canvas>
      </SceneErrorBoundary>

      <SceneProgressOverlay />

      {/* Subtle bottom vignette for HUD legibility */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/50 to-transparent" />
    </div>
  );
}


