'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

// European roulette wheel sequence (clockwise from top position)
export const EUROPEAN_SEQUENCE = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export function numberColor(n: number): 'green' | 'red' | 'black' {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

interface RouletteWheelProps {
  /** Current wheel rotation in degrees */
  rotation: number;
  /** Ball angle around wheel in degrees */
  ballAngle: number;
  /** Ball distance from center (1.8 = outer track, ~0.68 = pocket) */
  ballRadius: number;
  /** Ball vertical bounce offset */
  ballY: number;
  /** Currently winning number (highlights pocket) */
  winningNumber: number | null;
}

export function RouletteWheel({
  rotation,
  ballAngle,
  ballRadius,
  ballY,
  winningNumber,
}: RouletteWheelProps) {
  return (
    <group
      rotation={[rotation * (Math.PI / 180), 0, 0]}
      position={[0, 0.45, 0]}
    >
      {/* Wheel base - mahogany */}
      <mesh>
        <cylinderGeometry args={[1.85, 1.85, 0.3, 64]} />
        <meshStandardMaterial color="#8b4513" roughness={0.3} metalness={0.1} />
      </mesh>

      {/* Pockets around the wheel */}
      {EUROPEAN_SEQUENCE.map((num) => {
        const angle = (EUROPEAN_SEQUENCE.indexOf(num) * (360 / EUROPEAN_SEQUENCE.length)) * (Math.PI / 180);
        const col = numberColor(num);
        const isWinner = winningNumber === num;
        const pocketRadius = 1.55;
        const px = Math.cos(angle) * pocketRadius;
        const pz = Math.sin(angle) * pocketRadius;

        return (
          <mesh
            key={num}
            position={[px, 0.02, pz]}
            rotation={[0, angle, 0]}
          >
            <boxGeometry args={[0.12, 0.04, 0.28]} />
            <meshStandardMaterial
              color={col === 'green' ? '#228b22' : col === 'red' ? '#8b0000' : '#000000'}
              roughness={0.3}
            />
            {/* Number label */}
            <mesh position={[0, 0.03, 0]}>
              <boxGeometry args={[0.08, 0.01, 0.16]} />
              <meshBasicMaterial color={isWinner ? '#f1c40f' : '#ffffff'} />
            </mesh>
          </mesh>
        );
      })}

      {/* Ball */}
      <mesh
        position={[
          Math.cos(ballAngle * (Math.PI / 180)) * ballRadius,
          0.62 + ballY,
          Math.sin(ballAngle * (Math.PI / 180)) * ballRadius,
        ]}
      >
        <sphereGeometry args={[0.05, 16, 16]} />
        <meshStandardMaterial color="#ffffff" roughness={0.1} metalness={0.9} />
      </mesh>
    </group>
  );
}

/**
 * Animates the roulette wheel and ball.
 *
 * The backend determines the winning number first. This component receives
 * that number and spins the wheel so the winning pocket lands at the top,
 * then drops the ball into it.
 */
interface UseRouletteAnimationProps {
  winningNumber: number | null;
  spinning: boolean;
  onAnimationComplete: () => void;
}

export function useRouletteAnimation({
  winningNumber,
  spinning,
  onAnimationComplete,
}: UseRouletteAnimationProps) {
  const [wheelRotation, setWheelRotation] = useState(0);
  const [ballAngle, setBallAngle] = useState(0);
  const [ballRadius, setBallRadius] = useState(1.8);
  const [ballY, setBallY] = useState(0);
  const [ballDropped, setBallDropped] = useState(false);
  const rafRef = useRef<number | null>(null);

  const cancelAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  // Reset when no active spin
  useEffect(() => {
    if (!winningNumber) {
      cancelAnimation();
      setWheelRotation(0);
      setBallAngle(0);
      setBallRadius(1.8);
      setBallY(0);
      setBallDropped(false);
    }
  }, [winningNumber, cancelAnimation]);

  // Start animation when result arrives
  useEffect(() => {
    if (!winningNumber || !spinning) return;

    cancelAnimation();

    const seqIndex = EUROPEAN_SEQUENCE.indexOf(winningNumber);
    if (seqIndex === -1) {
      onAnimationComplete();
      return;
    }

    // Each pocket is 360/37 degrees apart. Rotate so winning pocket ends at top.
    const pocketAngle = (360 / EUROPEAN_SEQUENCE.length) * seqIndex;
    const targetRotation = -pocketAngle;

    const spins = 5 + Math.random() * 3;
    const finalRotation = targetRotation - spins * 360;

    let startTime: number | null = null;
    const duration = 4000;

    const animate = (time: number) => {
      if (!startTime) startTime = time;
      const elapsed = time - startTime;
      const progress = Math.min(elapsed / duration, 1);

      // Ball spins around wheel (opposite direction to wheel rotation)
      const ballSpin = -progress * 1200;
      setBallAngle(ballSpin);

      // Ball moves inward from outer track to pocket area
      const easeIn = 1 - Math.pow(1 - progress, 3);
      setBallRadius(1.8 - easeIn * 1.12);

      // Ball bounces as it settles into pocket
      if (progress > 0.85) {
        const bounceProgress = (progress - 0.85) / 0.15;
        const bounce = Math.sin(bounceProgress * Math.PI * 4) * Math.exp(-bounceProgress * 6) * 0.05;
        setBallY(bounce);
      }

      // Smoothly rotate wheel toward final position
      const easeOut = 1 - Math.pow(1 - progress, 3);
      const currentRotation = easeOut * finalRotation;
      setWheelRotation(currentRotation);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(animate);
      } else {
        setBallDropped(true);
        setBallRadius(0.68);
        setBallY(0);
        rafRef.current = null;
        onAnimationComplete();
      }
    };

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [winningNumber, spinning, cancelAnimation, onAnimationComplete]);

  return { wheelRotation, ballAngle, ballRadius, ballY, ballDropped };
}
