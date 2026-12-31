'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { RouletteWheel, useRouletteAnimation } from './RouletteWheel3D';
import { RouletteBettingTable, BettingChips } from './RouletteBettingTable3D';
import { RouletteChip3D } from './RouletteChip3D';

interface Roulette3DSceneProps {
  bets: Array<{ type: string; value?: number; amount: number }>;
  chipDenomination: number;
  onPlaceBet: (type: string, value?: number) => void;
  onRemoveBet: (index: number) => void;
  onClearBets: () => void;
  winningNumber: number | null;
  onSpin: (bets: Array<{ type: string; value?: number; amount: number }>) => Promise<void>;
  spinning: boolean;
  balance: number;
  totalStake: number;
}

export function Roulette3DScene({
  bets,
  chipDenomination,
  onPlaceBet,
  onRemoveBet,
  onClearBets,
  winningNumber,
  onSpin,
  spinning,
  balance,
  totalStake,
}: Roulette3DSceneProps) {
  const [animComplete, setAnimComplete] = useState(false);
  const [animateWheel, setAnimateWheel] = useState(false);

  const { wheelRotation, ballAngle, ballRadius, ballY, ballDropped } = useRouletteAnimation({
    winningNumber,
    spinning,
    onAnimationComplete: () => {
      setAnimComplete(true);
    },
  });

  // Reset animation state when a new spin starts
  useEffect(() => {
    if (spinning && !winningNumber) {
      setAnimComplete(false);
      setAnimateWheel(false);
    }
  }, [spinning, winningNumber]);

  // Trigger wheel animation when we have a result
  useEffect(() => {
    if (winningNumber && spinning) {
      setAnimateWheel(true);
    }
  }, [winningNumber, spinning]);

  const handleSpin = useCallback(async () => {
    if (bets.length === 0 || spinning) return;
    void onSpin(bets);
  }, [bets, spinning, onSpin]);

  return (
    <div className="relative w-full max-w-5xl mx-auto h-[640px]">
      <div className="absolute inset-0 flex flex-col items-center justify-center p-4">
        <Canvas
          camera={{ position: [0, 4.5, 7], fov: 45 }}
          shadows
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        >
          <ambientLight intensity={0.5} />
          <directionalLight position={[5, 10, 5]} intensity={1.1} castShadow />
          <pointLight position={[-5, 6, 4]} intensity={0.7} />
          <pointLight position={[5, 6, -4]} intensity={0.5} />

          {/* Table surface - emerald green felt */}
          <mesh>
            <boxGeometry args={[14, 0.1, 14]} />
            <meshStandardMaterial color="#14532d" roughness={0.9} />
          </mesh>

          {/* Wheel base - mahogany */}
          <mesh position={[0, 0.06, 0]}>
            <cylinderGeometry args={[2.0, 2.0, 0.5, 64]} />
            <meshStandardMaterial color="#5d2e0c" roughness={0.4} metalness={0.2} />
          </mesh>

          {/* Roulette wheel with animation */}
          <RouletteWheel
            rotation={animateWheel ? wheelRotation : 0}
            ballAngle={animateWheel ? ballAngle : 0}
            ballRadius={animateWheel ? ballRadius : 1.8}
            ballY={animateWheel ? ballY : 0}
            winningNumber={winningNumber}
          />

          {/* Betting table */}
          <RouletteBettingTable
            bets={bets}
            chipDenomination={chipDenomination}
            onPlaceBet={onPlaceBet}
            onRemoveBet={onRemoveBet}
          />

          {/* Chips on betting positions */}
          <BettingChips
            bets={bets}
            chipDenomination={chipDenomination}
            onRemoveBet={onRemoveBet}
          />
        </Canvas>
      </div>
    </div>
  );
}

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
