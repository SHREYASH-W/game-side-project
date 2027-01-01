import { z } from 'zod';

import { prisma } from '@/lib/prisma';

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export class GameDisabledError extends Error {
  constructor(slug: string) {
    super(`Game '${slug}' is disabled.`);
    this.name = 'GameDisabledError';
  }
}

// ---------------------------------------------------------------------------
// Per-game Zod schemas with sane defaults
// ---------------------------------------------------------------------------

export const rouletteConfigSchema = z.object({
  // multipliers returned as "how much you get back per unit bet" (stake included)
  evenMoney: z.number().min(1).max(5).default(2),
  dozen: z.number().min(1).max(5).default(3),
  column: z.number().min(1).max(5).default(3),
  single: z.number().min(1).max(100).default(36),
  maxPayoutExposure: z.number().int().nonnegative().default(100000),
});

export type RouletteConfig = z.infer<typeof rouletteConfigSchema>;

export const blackjackConfigSchema = z.object({
  deckCount: z.number().int().min(1).max(8).default(6),
  dealerStandsOn: z.union([z.literal(17), z.literal(18)]).default(17),
  minBet: z.number().int().positive().optional(),
  maxBet: z.number().int().positive().optional(),
  blackjackPayout: z.number().min(1.25).max(2).default(1.5),
  maxPayoutExposure: z.number().int().nonnegative().default(100000),
});

export type BlackjackConfig = z.infer<typeof blackjackConfigSchema>;

const symbolSchema = z.object({
  name: z.string().min(1),
  weight: z.number().positive(),
});

export const slotsConfigSchema = z.object({
  symbols: z.array(symbolSchema).min(5).max(8).default([
    { name: '🍒', weight: 30 },
    { name: '🍋', weight: 25 },
    { name: '🔔', weight: 20 },
    { name: '⭐', weight: 15 },
    { name: '💎', weight: 10 },
  ]),
  paytable: z
    .record(z.string(), z.number().positive())
    // Default multipliers are tuned so the theoretical RTP from the default
    // symbol weights lands on the ~96% target (see HouseEdgeEngine.slots):
    // Σ (weight/total)³ × multiplier = 0.9595.
    .default({
      '🍒-🍒-🍒': 10,
      '🍋-🍋-🍋': 12,
      '🔔-🔔-🔔': 18,
      '⭐-⭐-⭐': 32,
      '💎-💎-💎': 250,
    }),
  jackpot: z
    .object({
      enabled: z.boolean().default(false),
      seed: z.number().int().positive().default(10000),
      contributionRate: z.number().min(0).max(1).default(0.01),
      current: z.number().int().nonnegative().optional(),
    })
    .default({ enabled: false, seed: 10000, contributionRate: 0.01 }),
  maxPayoutExposure: z.number().int().nonnegative().default(100000),
});

export type SlotsConfig = z.infer<typeof slotsConfigSchema>;

export const diceConfigSchema = z.object({
  diceCount: z.number().int().min(1).max(6).default(1),
  sides: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(12), z.literal(20)]).default(6),
  houseEdge: z.number().min(0).max(0.1).default(0.02),
  maxPayoutExposure: z.number().int().nonnegative().default(100000),
});

export type DiceConfig = z.infer<typeof diceConfigSchema>;

export const coinflipConfigSchema = z.object({
  houseEdge: z.number().min(0).max(0.5).default(0.02),
  payoutMultiplier: z.number().min(1.1).max(2).default(1.96),
  maxPayoutExposure: z.number().int().nonnegative().default(100000),
});

export type CoinflipConfig = z.infer<typeof coinflipConfigSchema>;

export const pokerConfigSchema = z.object({
  smallBlind: z.number().int().positive().default(5),
  bigBlind: z.number().int().positive().default(10),
  maxSeats: z.number().int().min(2).max(9).default(6),
  minBuyIn: z.number().int().positive().default(100),
  maxBuyIn: z.number().int().positive().default(10000),
  // Transparent table rake: percentage of each pot the house retains, capped
  // per pot so large pots never pay an uncapped fee.
  rakePercent: z.number().min(0).max(0.2).default(0.05),
  rakeCap: z.number().int().nonnegative().default(50),
  maxPayoutExposure: z.number().int().nonnegative().default(100000),
});

export type PokerConfig = z.infer<typeof pokerConfigSchema>;

const DEFAULT_HORSE_WEIGHTS = {
  'silver-comet': 22,
  'velvet-thunder': 18,
  'golden-standard': 20,
  'midnight-monarch': 14,
  'desert-crown': 14,
  'royal-tempest': 12,
  'copper-comet': 10,
  'imperial-star': 10,
  'wild-card': 10,
  'cinder-king': 10,
};
const HORSE_IDS = Object.keys(DEFAULT_HORSE_WEIGHTS);

export const horseRacingConfigSchema = z.object({
  bettingSeconds: z.number().int().min(15).max(120).default(30),
  raceSeconds: z.number().int().min(8).max(30).default(14),
  horseCount: z.number().int().min(6).max(10).default(6),
  commissionRate: z.number().min(0.02).max(0.06).default(0.04),
  horseWeights: z.record(z.string(), z.number().positive().max(1000)).default(DEFAULT_HORSE_WEIGHTS)
    .refine((weights) => HORSE_IDS.every((id) => Number.isFinite(weights[id]) && weights[id] > 0), 'Weights must be set for all entered horses.'),
  maxPayoutExposure: z.number().int().positive().default(100000),
});
export type HorseRacingConfig = z.infer<typeof horseRacingConfigSchema>;

export const predictionConfigSchema = z.object({
  tradingFeeRate: z.number().min(0.0025).max(0.02).default(0.01),
  maxOrderSize: z.number().int().positive().max(100000).default(10000),
  minPrice: z.number().min(0.01).max(0.49).default(0.01),
  maxPrice: z.number().min(0.51).max(0.99).default(0.99),
});
export type PredictionConfig = z.infer<typeof predictionConfigSchema>;

export const crashConfigSchema = z.object({
  houseEdge: z.number().min(0.01).max(0.05).default(0.02),
  maxMultiplier: z.number().min(10).max(10000).default(1000),
  bettingSeconds: z.number().int().min(3).max(20).default(8),
  roundSeconds: z.number().int().min(15).max(120).default(60),
  growthRate: z.number().min(0.05).max(0.5).default(0.12),
  maxPayoutExposure: z.number().int().positive().default(100000),
});
export type CrashConfig = z.infer<typeof crashConfigSchema>;

// ---------------------------------------------------------------------------
// Default configs keyed by slug
// ---------------------------------------------------------------------------

const defaultConfigs: Record<string, unknown> = {
  roulette: rouletteConfigSchema.parse({}),
  blackjack: blackjackConfigSchema.parse({}),
  slots: slotsConfigSchema.parse({}),
  dice: diceConfigSchema.parse({}),
  coinflip: coinflipConfigSchema.parse({}),
  poker: pokerConfigSchema.parse({}),
  'horse-racing': horseRacingConfigSchema.parse({}),
  prediction: predictionConfigSchema.parse({}),
  crash: crashConfigSchema.parse({}),
};

export function parseGameCustomConfig(slug: string, raw: unknown): unknown {
  try {
    switch (slug) {
      case 'roulette':
        return rouletteConfigSchema.parse(raw ?? {});
      case 'blackjack':
        return blackjackConfigSchema.parse(raw ?? {});
      case 'slots':
        return slotsConfigSchema.parse(raw ?? {});
      case 'dice':
        return diceConfigSchema.parse(raw ?? {});
      case 'coinflip':
        return coinflipConfigSchema.parse(raw ?? {});
      case 'poker':
        return pokerConfigSchema.parse(raw ?? {});
      case 'horse-racing':
        return horseRacingConfigSchema.parse(raw ?? {});
      case 'prediction':
        return predictionConfigSchema.parse(raw ?? {});
      case 'crash':
        return crashConfigSchema.parse(raw ?? {});
      default:
        return raw ?? {};
    }
  } catch (err) {
    console.error(`[GameConfig] Invalid customConfig for '${slug}', falling back to defaults:`, err);
    return defaultConfigs[slug] ?? {};
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface GameConfigRow {
  id: string;
  gameSlug: string;
  name: string;
  isEnabled: boolean;
  entryFee: number;
  minBet: number;
  maxBet: number;
  payoutMultiplier: number;
  customConfig: unknown;
}

export async function getGameConfig(slug: string): Promise<GameConfigRow & { parsedConfig: unknown }> {
  const config = await prisma.gameConfig.findUnique({ where: { gameSlug: slug } });

  if (!config) {
    // Return a sensible default if the row doesn't exist yet
    throw new GameDisabledError(slug);
  }

  if (!config.isEnabled) {
    throw new GameDisabledError(slug);
  }

  const parsedConfig = parseGameCustomConfig(slug, config.customConfig);

  return {
    id: config.id,
    gameSlug: config.gameSlug,
    name: config.name,
    isEnabled: config.isEnabled,
    entryFee: config.entryFee,
    minBet: config.minBet,
    maxBet: config.maxBet,
    payoutMultiplier: config.payoutMultiplier,
    customConfig: config.customConfig,
    parsedConfig,
  };
}

export async function getAllEnabledGames() {
  const configs = await prisma.gameConfig.findMany({
    where: { isEnabled: true },
    orderBy: { gameSlug: 'asc' },
  });

  return configs.map((config) => ({
    id: config.id,
    gameSlug: config.gameSlug,
    name: config.name,
    isEnabled: config.isEnabled,
    entryFee: config.entryFee,
    minBet: config.minBet,
    maxBet: config.maxBet,
    payoutMultiplier: config.payoutMultiplier,
    parsedConfig: parseGameCustomConfig(config.gameSlug, config.customConfig),
  }));
}
