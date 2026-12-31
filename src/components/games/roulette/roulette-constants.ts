// Shared roulette constants, layout math, and visual palette.
// Pure data / helpers only — safe to import from any component.

export type BetType =
  | 'red'
  | 'black'
  | 'odd'
  | 'even'
  | 'low'
  | 'high'
  | 'dozen'
  | 'column'
  | 'single';

export interface BetSelection {
  type: BetType;
  value?: number;
  amount: number;
  /** Individual chip denominations placed on this spot, in stacking order. */
  chips: number[];
}

export const betKey = (type: string, value?: number): string =>
  value === undefined ? type : `${type}:${value}`;

// European single-zero wheel, clockwise from 0 (matches the backend payout table).
export const EUROPEAN_SEQUENCE: number[] = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

export const POCKET_COUNT = EUROPEAN_SEQUENCE.length; // 37
export const POCKET_STEP = (Math.PI * 2) / POCKET_COUNT;

export const RED_NUMBERS = new Set<number>([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export type PocketColor = 'green' | 'red' | 'black';

export function numberColor(n: number): PocketColor {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

export const pocketColorHex = (n: number): string => {
  const c = numberColor(n);
  return c === 'green' ? '#109448' : c === 'red' ? '#c81722' : '#15151a';
};

// ---------------------------------------------------------------------------
// Wheel geometry (GLB rotor local space)
// ---------------------------------------------------------------------------

// The supplied roulette-wheel.glb has 37 evenly spaced pocket slots. Slot 0 in
// the GLB sits at this angle (atan2(z, x)); we overlay the true European
// sequence on those slots so the physical pockets match the backend.
export const GLB_SLOT0_ANGLE = (-177.6 * Math.PI) / 180;

export const slotAngle = (slot: number): number => GLB_SLOT0_ANGLE + slot * POCKET_STEP;

// Where the ball comes to rest at the end of every spin (world angle in the
// wheel plane: -PI/2 is the far/top side of the wheel from the player view).
export const POINTER_ANGLE = -Math.PI / 2;

export const POCKET_INNER_R = 0.205;
export const POCKET_OUTER_R = 0.342;
export const POCKET_BALL_R = 0.272;
export const TRACK_BALL_R = 0.44;
// heights in the wheel root's local space (scale 1, before the 0.9 scene scale)
export const POCKET_SURFACE_Y = 0.03 + 0.085; // rotor offset + pocket top
export const TRACK_SURFACE_Y = 0.2;
export const BALL_RADIUS = 0.023;
export const POCKET_REST_Y = POCKET_SURFACE_Y + BALL_RADIUS;
export const TRACK_REST_Y = TRACK_SURFACE_Y + BALL_RADIUS;

// ---------------------------------------------------------------------------
// Table layout (world coordinates, from the felt texture UV mapping)
// ---------------------------------------------------------------------------

export const FELT_Y = 0.826; // top surface of the felt
export const FELT_X0 = -0.42;
export const FELT_X1 = 1.32;
export const FELT_Z0 = -0.57;
export const FELT_Z1 = 0.57;

const texX = (px: number) => FELT_X0 + (px / 1024) * (FELT_X1 - FELT_X0);
const texZ = (py: number) => FELT_Z0 + (py / 512) * (FELT_Z1 - FELT_Z0);
const SCALE_X = (FELT_X1 - FELT_X0) / 1024;
const SCALE_Z = (FELT_Z1 - FELT_Z0) / 512;

// Standalone wheel placement inside the left green felt bay of the table GLB.
export const WHEEL_POSITION: [number, number, number] = [-0.87, 0.8, 0.0];
export const WHEEL_SCALE = 0.9;

export type BetSpotKind = 'number' | 'zero' | 'column' | 'dozen' | 'outside';

export interface BetSpot {
  key: string;
  type: BetType;
  value?: number;
  x: number;
  z: number;
  w: number;
  h: number;
  kind: BetSpotKind;
  label: string;
  /** secondary style hints for canvas labels */
  tone?: 'red' | 'black' | 'green' | 'neutral';
}

function makeSpots(): BetSpot[] {
  const spots: BetSpot[] = [];

  // 12 columns x 3 rows: bottom row = 1,4,7..., middle = 2,5,8..., top = 3,6,9...
  for (let col = 0; col < 12; col++) {
    for (let row = 0; row < 3; row++) {
      const n = col * 3 + (3 - row); // row 2 (bottom) -> col*3+1, row 1 -> +2, row 0 -> +3
      const color = numberColor(n);
      spots.push({
        key: betKey('single', n),
        type: 'single',
        value: n,
        x: texX(120 + 64 * (col + 0.5)),
        z: texZ(40 + 100 * (row + 0.5)),
        w: 64 * SCALE_X,
        h: 100 * SCALE_Z,
        kind: 'number',
        label: String(n),
        tone: color,
      });
    }
  }

  // Zero cell (left of the middle row)
  spots.push({
    key: betKey('single', 0),
    type: 'single',
    value: 0,
    x: texX(80),
    z: texZ(190),
    w: 80 * SCALE_X,
    h: 100 * SCALE_Z,
    kind: 'zero',
    label: '0',
    tone: 'green',
  });

  // 2:1 column bets (right edge), top row = column 3, middle = 2, bottom = 1
  for (let row = 0; row < 3; row++) {
    const value = 3 - row;
    spots.push({
      key: betKey('column', value),
      type: 'column',
      value,
      x: texX(928),
      z: texZ(40 + 100 * (row + 0.5)),
      w: 80 * SCALE_X,
      h: 100 * SCALE_Z,
      kind: 'column',
      label: '2:1',
      tone: 'neutral',
    });
  }

  // Dozens row
  const dozenLabels = ['1st 12', '2nd 12', '3rd 12'];
  for (let d = 0; d < 3; d++) {
    spots.push({
      key: betKey('dozen', d + 1),
      type: 'dozen',
      value: d + 1,
      x: texX(120 + 256 * (d + 0.5)),
      z: texZ(370),
      w: 256 * SCALE_X,
      h: 60 * SCALE_Z,
      kind: 'dozen',
      label: dozenLabels[d],
      tone: 'neutral',
    });
  }

  // Outside even-money bets
  const outside: Array<{ type: BetType; label: string; tone: BetSpot['tone'] }> = [
    { type: 'low', label: '1-18', tone: 'neutral' },
    { type: 'even', label: 'EVEN', tone: 'neutral' },
    { type: 'red', label: 'RED', tone: 'red' },
    { type: 'black', label: 'BLACK', tone: 'black' },
    { type: 'odd', label: 'ODD', tone: 'neutral' },
    { type: 'high', label: '19-36', tone: 'neutral' },
  ];
  outside.forEach((o, i) => {
    spots.push({
      key: betKey(o.type),
      type: o.type,
      x: texX(120 + 128 * (i + 0.5)),
      z: texZ(435),
      w: 128 * SCALE_X,
      h: 70 * SCALE_Z,
      kind: 'outside',
      label: o.label,
      tone: o.tone,
    });
  });

  return spots;
}

export const BET_SPOTS: BetSpot[] = makeSpots();

export const BET_SPOT_BY_KEY: Record<string, BetSpot> = Object.fromEntries(
  BET_SPOTS.map((s) => [s.key, s]),
);

export const CHIP_DENOMINATIONS = [1, 5, 10, 25, 50, 100, 500, 1000] as const;

export interface ChipStyle {
  base: string;
  stripe: string;
  text: string;
  metalness: number;
}

export const CHIP_STYLES: Record<number, ChipStyle> = {
  1: { base: '#f3eee2', stripe: '#1f6f54', text: '#1c2a24', metalness: 0.05 },
  5: { base: '#c0392b', stripe: '#f6efe4', text: '#fff7ea', metalness: 0.05 },
  10: { base: '#1f4fc4', stripe: '#f6efe4', text: '#f6f2ff', metalness: 0.05 },
  25: { base: '#1e8449', stripe: '#f6efe4', text: '#f4fff5', metalness: 0.05 },
  50: { base: '#e08a1e', stripe: '#3a2410', text: '#241405', metalness: 0.06 },
  100: { base: '#1b1b22', stripe: '#d8b45a', text: '#f4d98a', metalness: 0.15 },
  500: { base: '#6d3a9e', stripe: '#f0e0ff', text: '#f6ecff', metalness: 0.1 },
  1000: { base: '#d4af37', stripe: '#1a1a1a', text: '#1a1408', metalness: 0.35 },
};

export const chipStyleFor = (denomination: number): ChipStyle =>
  CHIP_STYLES[denomination] ?? {
    base: '#e5e5e5',
    stripe: '#333333',
    text: '#111111',
    metalness: 0.05,
  };

export const formatCredits = (n: number): string => n.toLocaleString('en-US');

export const chipLabel = (denomination: number): string =>
  denomination >= 1000 ? `${denomination / 1000}K` : String(denomination);
