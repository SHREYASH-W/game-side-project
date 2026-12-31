'use client';

import React from 'react';
import { RouletteChip3D } from './RouletteChip3D';
import { EUROPEAN_SEQUENCE, numberColor } from './RouletteWheel3D';

interface BettingTableProps {
  bets: Array<{ type: string; value?: number; amount: number }>;
  chipDenomination: number;
  onPlaceBet: (type: string, value?: number) => void;
  onRemoveBet: (index: number) => void;
}

/** Compute chip stack positions in a circle around a betting spot. */
function getChipPositions(count: number): Array<{ x: number; z: number }> {
  const positions: Array<{ x: number; z: number }> = [];
  const radius = 0.08;
  for (let i = 0; i < count; i++) {
    const angle = (i / Math.max(count, 1)) * Math.PI * 2;
    positions.push({
      x: Math.cos(angle) * radius,
      z: Math.sin(angle) * radius,
    });
  }
  return positions;
}

export function RouletteBettingTable({
  bets,
  chipDenomination,
  onPlaceBet,
  onRemoveBet,
}: BettingTableProps) {
  return (
    <group position={[0, 0.06, -2]}>
      {/* Individual number pockets around the wheel */}
      {EUROPEAN_SEQUENCE.map((num) => {
        const col = numberColor(num);
        const angle =
          ((EUROPEAN_SEQUENCE.indexOf(num) / EUROPEAN_SEQUENCE.length) * 360 - 90) *
          (Math.PI / 180);
        const radius = 1.1;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        return (
          <mesh
            key={`num-${num}`}
            position={[x, 0.07, z]}
            rotation={[0, angle, 0]}
            onClick={() => onPlaceBet('single', num)}
          >
            <boxGeometry args={[0.22, 0.02, 0.22]} />
            <meshStandardMaterial
              color={col === 'green' ? '#228b22' : '#000000'}
              roughness={0.4}
            />
          </mesh>
        );
      })}

      {/* Even-money and group bets */}
      {[
        { label: 'Red', type: 'red' as const, i: 0 },
        { label: 'Black', type: 'black' as const, i: 1 },
        { label: 'Odd', type: 'odd' as const, i: 2 },
        { label: 'Even', type: 'even' as const, i: 3 },
        { label: '1-18', type: 'low' as const, i: 4 },
        { label: '19-36', type: 'high' as const, i: 5 },
      ].map(({ label, type, i }) => {
        const x = -1.4 + (i % 3) * 1.4;
        const z = 1.2 + Math.floor(i / 3) * 0.9;
        return (
          <mesh
            key={label}
            position={[x, 0.07, z]}
            onClick={() => onPlaceBet(type)}
          >
            <boxGeometry args={[1.2, 0.02, 0.7]} />
            <meshStandardMaterial color="#1a1a2e" roughness={0.5} />
          </mesh>
        );
      })}

      {/* Dozens */}
      {[
        { label: '1st 12', dozen: 1 },
        { label: '2nd 12', dozen: 2 },
        { label: '3rd 12', dozen: 3 },
      ].map(({ label, dozen }, i) => (
        <mesh
          key={label}
          position={[-1.4 + i * 1.4, 0.07, 3.0]}
          onClick={() => onPlaceBet('dozen', dozen)}
        >
          <boxGeometry args={[1.2, 0.02, 0.7]} />
          <meshStandardMaterial color="#1a1a2e" roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

/** Renders chips for all placed bets on the table. */
export function BettingChips({
  bets,
  chipDenomination,
  onRemoveBet,
}: {
  bets: Array<{ type: string; value?: number; amount: number }>;
  chipDenomination: number;
  onRemoveBet: (index: number) => void;
}) {
  return (
    <group>
      {bets.map((bet, i) => {
        const chipCount = Math.ceil(bet.amount / chipDenomination);
        const positions = getChipPositions(chipCount);
        return positions.map((pos, j) => (
          <RouletteChip3D
            key={`chip-${i}-${j}`}
            denomination={chipDenomination}
            x={pos.x}
            y={0.08}
            z={pos.z}
            rotationX={-Math.PI / 2}
            stackOffset={j}
            onClick={() => onRemoveBet(i)}
          />
        ));
      })}
    </group>
  );
}
