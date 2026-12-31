'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

import {
  BALL_RADIUS,
  EUROPEAN_SEQUENCE,
  POCKET_BALL_R,
  POCKET_INNER_R,
  POCKET_OUTER_R,
  POCKET_REST_Y,
  POCKET_STEP,
  POCKET_SURFACE_Y,
  POINTER_ANGLE,
  TRACK_BALL_R,
  TRACK_REST_Y,
  WHEEL_POSITION,
  WHEEL_SCALE,
  numberColor,
  pocketColorHex,
  slotAngle,
} from './roulette-constants';
import { playSpinSound } from './roulette-audio';

export const WHEEL_MODEL_URL = '/models/roulette/roulette-wheel.glb';

export interface SpinRequest {
  number: number;
  token: number;
}

const TAU = Math.PI * 2;
const mod = (v: number, m: number) => ((v % m) + m) % m;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smoothstep = (t: number) => t * t * (3 - 2 * t);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/** Rotor spin curve: quick smooth acceleration, long natural deceleration. */
const ROTOR_ACCEL_FRAC = 0.15;
function rotorProgress(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const t0 = ROTOR_ACCEL_FRAC;
  const norm = t0 / 2 + (1 - t0) / 2.5;
  if (t < t0) return (t * t) / (2 * t0 * norm);
  const u = (1 - t) / (1 - t0);
  return (t0 / 2 + ((1 - t0) / 2.5) * (1 - Math.pow(u, 2.5))) / norm;
}

const SPIN_DURATION = 5.6;
const LOCK_FRAC = 0.62;
const LIFT_FRAC = 0.09;
const DROP_HOPS: Array<[number, number, number]> = [
  [0.22, 0.02, 0.035],
  [0.42, 0.013, 0.03],
  [0.58, 0.009, 0.028],
];

// ---------------------------------------------------------------------------
// Pocket ring overlay (matches the GLB rotor slot angles with the true
// European sequence and colors, independent of the GLB's generic coloring)
// ---------------------------------------------------------------------------

const POCKET_TOP_Y = POCKET_SURFACE_Y + 0.001; // wrapper space (rotor offset included)
const LABEL_Y = POCKET_TOP_Y + 0.0018;
const LABEL_RADIUS = 0.3;

function buildPocketGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const segments = 5;
  const halfSpan = POCKET_STEP * 0.47;
  const color = new THREE.Color();

  for (let slot = 0; slot < EUROPEAN_SEQUENCE.length; slot++) {
    const num = EUROPEAN_SEQUENCE[slot];
    color.set(pocketColorHex(num));
    const center = slotAngle(slot);
    for (let i = 0; i < segments; i++) {
      const a0 = center - halfSpan + (2 * halfSpan * i) / segments;
      const a1 = center - halfSpan + (2 * halfSpan * (i + 1)) / segments;
      const p = (a: number, r: number): [number, number, number] => [
        Math.cos(a) * r,
        POCKET_TOP_Y,
        Math.sin(a) * r,
      ];
      const in0 = p(a0, POCKET_INNER_R);
      const out0 = p(a0, POCKET_OUTER_R);
      const in1 = p(a1, POCKET_INNER_R);
      const out1 = p(a1, POCKET_OUTER_R);
      for (const v of [in0, out0, in1, out0, out1, in1]) {
        positions.push(v[0], v[1], v[2]);
        normals.push(0, 1, 0);
        colors.push(color.r, color.g, color.b);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}

const numberTextureCache = new Map<number, THREE.CanvasTexture>();
function getNumberTexture(num: number): THREE.CanvasTexture {
  const cached = numberTextureCache.get(num);
  if (cached) return cached;
  const w = 160;
  const h = 80;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  ctx.font = '700 70px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.strokeStyle = 'rgba(0,0,0,0.65)';
  ctx.strokeText(String(num), w / 2, h / 2 + 3);
  ctx.fillStyle = '#fbf5e2';
  ctx.fillText(String(num), w / 2, h / 2 + 3);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  numberTextureCache.set(num, tex);
  return tex;
}

// ---------------------------------------------------------------------------
// Spin animation definition
// ---------------------------------------------------------------------------

interface SpinAnim {
  active: boolean;
  startTime: number | null;
  winnerSlot: number;
  aStart: number;
  delta: number;
  residual: number;
  ballStartAngle: number;
  ballStartRadius: number;
  ballStartY: number;
  deltaBall: number;
  thetaK: number;
  aLock: number;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface RouletteWheel3DProps {
  spinRequest: SpinRequest | null;
  onSpinComplete: () => void;
}

export function RouletteWheel3D({ spinRequest, onSpinComplete }: RouletteWheel3DProps) {
  const gltf = useGLTF(WHEEL_MODEL_URL);

  const { base, rotor, pocketGeometry, pocketMaterial } = useMemo(() => {
    const root = gltf.scene.clone(true);
    let rotorObj: THREE.Object3D | null = null;
    root.traverse((o) => {
      if (o.name === 'Roulette_Wheel_Rotor') rotorObj = o;
    });

    // Hide the baked-in static ball and the GLB's generic pocket colors; we
    // replace them with our true European pocket ring and an animated ball.
    const hideMats = new Set(['Chip_White', 'Pocket_Red', 'Pocket_Black', 'Pocket_Green']);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material as THREE.Material | THREE.Material[];
      const name = Array.isArray(mat) ? mat[0]?.name ?? '' : mat?.name ?? '';
      if (hideMats.has(name)) {
        mesh.visible = false;
        return;
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });

    let rotorNode: THREE.Object3D;
    if (rotorObj) {
      (rotorObj as THREE.Object3D).removeFromParent();
      rotorNode = rotorObj;
    } else {
      rotorNode = new THREE.Group();
    }

    const pocketGeometry = buildPocketGeometry();
    const pocketMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.25,
    });

    return { base: root, rotor: rotorNode, pocketGeometry, pocketMaterial };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gltf]);

  const rotorRef = useRef<THREE.Group>(null);
  const ballRef = useRef<THREE.Mesh>(null);

  const rotorAngleRef = useRef(0);
  const ballStateRef = useRef({
    angle: slotAngle(0),
    radius: POCKET_BALL_R,
    y: POCKET_REST_Y,
  });
  const animRef = useRef<SpinAnim | null>(null);
  const lastTokenRef = useRef<number | null>(null);
  const completeCbRef = useRef(onSpinComplete);
  completeCbRef.current = onSpinComplete;

  // Start a new animation whenever the backend result arrives.
  useEffect(() => {
    if (!spinRequest) return;
    if (lastTokenRef.current === spinRequest.token) return;
    lastTokenRef.current = spinRequest.token;

    const winnerSlot = EUROPEAN_SEQUENCE.indexOf(spinRequest.number);
    if (winnerSlot < 0) {
      completeCbRef.current();
      return;
    }

    const aStart = rotorAngleRef.current;
    const thetaK = slotAngle(winnerSlot);
    const targetMod = mod(thetaK - POINTER_ANGLE, TAU);
    const raw = mod(targetMod - aStart, TAU);
    const revolutions = 6;
    const delta = raw - revolutions * TAU; // negative: rotation.y decreases
    const aLock = aStart + delta * rotorProgress(LOCK_FRAC);

    const residual = (Math.random() * 2 - 1) * POCKET_STEP * 0.55;
    const lockTargetAngle = thetaK - aLock + residual;
    const ballStart = ballStateRef.current;

    // Ball rolls in the opposite direction (angle decreases).
    const turns = 6 + Math.floor(Math.random() * 2);
    const deltaBall = mod(ballStart.angle - lockTargetAngle, TAU) + turns * TAU;

    animRef.current = {
      active: true,
      startTime: null,
      winnerSlot,
      aStart,
      delta,
      residual,
      ballStartAngle: ballStart.angle,
      ballStartRadius: ballStart.radius,
      ballStartY: ballStart.y,
      deltaBall,
      thetaK,
      aLock,
    };

    playSpinSound(SPIN_DURATION, SPIN_DURATION * LOCK_FRAC);
  }, [spinRequest]);

  useFrame((state) => {
    const anim = animRef.current;
    const ball = ballStateRef.current;

    if (anim?.active) {
      if (anim.startTime === null) anim.startTime = state.clock.elapsedTime;
      const elapsed = state.clock.elapsedTime - anim.startTime;
      const tf = clamp01(elapsed / SPIN_DURATION);

      rotorAngleRef.current = anim.aStart + anim.delta * rotorProgress(tf);

      if (tf <= LOCK_FRAC) {
        // Free roll around the outer track, opposite to the rotor.
        const freeP = clamp01(tf / LOCK_FRAC);
        const spinEase = 1 - Math.pow(1 - freeP, 2.6);
        ball.angle = anim.ballStartAngle - anim.deltaBall * spinEase;

        if (tf < LIFT_FRAC) {
          const lift = smoothstep(clamp01(tf / LIFT_FRAC));
          ball.radius = lerp(anim.ballStartRadius, TRACK_BALL_R, lift);
          ball.y = lerp(anim.ballStartY, TRACK_REST_Y, lift);
        } else {
          const cruise = clamp01((tf - LIFT_FRAC) / (LOCK_FRAC - LIFT_FRAC));
          ball.radius =
            TRACK_BALL_R +
            0.004 * Math.sin(cruise * Math.PI * 5) * Math.sin(cruise * Math.PI);
          let hop = 0;
          for (const [at, amp, width] of DROP_HOPS) {
            const d = (cruise - at) / width;
            hop += amp * Math.exp(-d * d);
          }
          ball.y = TRACK_REST_Y + hop * Math.sin(Math.min(cruise * 1.04, 1) * Math.PI);
        }
      } else {
        // Captured: the rotor carries the ball in the pocket ring while it
        // bounces between separators and settles into the winning pocket.
        const s = clamp01((tf - LOCK_FRAC) / (1 - LOCK_FRAC));
        const pocketAngle = anim.thetaK - rotorAngleRef.current;
        const residual =
          anim.residual * Math.exp(-4.5 * s) * Math.cos(TAU * 1.5 * s) * (1 - s);
        ball.angle = pocketAngle + residual;

        const drop = easeOutCubic(clamp01(s / 0.3));
        ball.radius =
          lerp(TRACK_BALL_R, POCKET_BALL_R, drop) +
          0.016 * Math.exp(-5 * s) * Math.abs(Math.sin(Math.PI * 2.2 * s)) * (1 - s);

        // Stay at track height until the ball has cleared the outer rim,
        // then drop with a couple of damped bounces into the pocket.
        const yBase = lerp(
          TRACK_REST_Y,
          POCKET_REST_Y,
          easeInOutCubic(clamp01((s - 0.02) / 0.36)),
        );
        ball.y =
          yBase +
          0.018 * Math.abs(Math.sin(Math.PI * 2.4 * s)) * Math.exp(-4.2 * s) * (1 - s);
      }

      if (tf >= 1) {
        // Snap exactly into the winning pocket and report completion.
        ball.angle = anim.thetaK - rotorAngleRef.current;
        ball.radius = POCKET_BALL_R;
        ball.y = POCKET_REST_Y;
        anim.active = false;
        completeCbRef.current();
      }
    }

    if (rotorRef.current) rotorRef.current.rotation.y = rotorAngleRef.current;
    if (ballRef.current) {
      ballRef.current.position.set(
        Math.cos(ball.angle) * ball.radius,
        ball.y,
        Math.sin(ball.angle) * ball.radius,
      );
    }
  });

  const pocketLabels = useMemo(() => {
    return EUROPEAN_SEQUENCE.map((num, slot) => {
      const a = slotAngle(slot);
      return {
        num,
        position: [Math.cos(a) * LABEL_RADIUS, LABEL_Y, Math.sin(a) * LABEL_RADIUS] as [
          number,
          number,
          number,
        ],
        rotationY: -a - Math.PI / 2,
        texture: getNumberTexture(num),
        color: numberColor(num),
      };
    });
  }, []);

  return (
    <group position={WHEEL_POSITION} scale={WHEEL_SCALE}>
      <primitive object={base} />

      <group ref={rotorRef}>
        <primitive object={rotor} />

        {/* True European pocket ring */}
        <mesh geometry={pocketGeometry} material={pocketMaterial} />

        {/* Number labels on each pocket */}
        {pocketLabels.map((label) => (
          <group key={label.num} position={label.position} rotation={[0, label.rotationY, 0]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.072, 0.04]} />
              <meshBasicMaterial
                map={label.texture}
                transparent
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
          </group>
        ))}
      </group>

      <mesh ref={ballRef} castShadow>
        <sphereGeometry args={[BALL_RADIUS, 24, 18]} />
        <meshPhysicalMaterial
          color="#f8f5ec"
          roughness={0.16}
          metalness={0.05}
          clearcoat={0.7}
          clearcoatRoughness={0.12}
          envMapIntensity={1.2}
        />
      </mesh>
    </group>
  );
}

useGLTF.preload(WHEEL_MODEL_URL);
