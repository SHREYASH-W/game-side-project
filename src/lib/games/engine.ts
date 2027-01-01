/**
 * HouseEdgeEngine — pure, DB-free probability functions for all casino games.
 * No side effects, no I/O.
 */

import {
  rouletteConfigSchema,
  blackjackConfigSchema,
  slotsConfigSchema,
  diceConfigSchema,
  coinflipConfigSchema,
  pokerConfigSchema,
  horseRacingConfigSchema,
  predictionConfigSchema,
  crashConfigSchema,
  type SlotsConfig,
} from '@/lib/games/config';

// ---------------------------------------------------------------------------
// Roulette (European single-zero, 37 numbers)
// ---------------------------------------------------------------------------

const ROULETTE_TOTAL = 37;

type RouletteBetType =
  | 'single'
  | 'red'
  | 'black'
  | 'odd'
  | 'even'
  | 'low'
  | 'high'
  | 'dozen'
  | 'column';

function rouletteBetOutcomes(type: RouletteBetType): number {
  switch (type) {
    case 'single':
      return 1;
    case 'red':
    case 'black':
    case 'odd':
    case 'even':
    case 'low':
    case 'high':
      return 18;
    case 'dozen':
    case 'column':
      return 12;
  }
}

function roulettePayout(outcomes: number): number {
  return Math.floor(36 / outcomes);
}

const rouletteEngine = {
  /**
   * Theoretical RTP for a specific bet type on a European wheel.
   * = (winningOutcomes / 37) * payoutMultiplier
   */
  betTypeRTP(type: RouletteBetType): number {
    const outcomes = rouletteBetOutcomes(type);
    const payout = roulettePayout(outcomes);
    return (outcomes / ROULETTE_TOTAL) * payout;
  },

  /**
   * Overall theoretical RTP for European roulette = 36/37 ≈ 0.97297.
   * Applies uniformly to every bet type (all carry the same house edge of 1/37).
   */
  theoreticalRTP(): number {
    return 36 / 37;
  },
};

// ---------------------------------------------------------------------------
// Coin Flip (true 50/50)
// ---------------------------------------------------------------------------

const coinflipEngine = {
  /**
   * Payout multiplier (stake × multiplier = total return on win).
   * multiplier = (1 - houseEdge) * 2
   */
  payoutMultiplier(houseEdge: number): number {
    return (1 - houseEdge) * 2;
  },

  /**
   * Theoretical RTP = 1 - houseEdge.
   */
  theoreticalRTP(houseEdge: number): number {
    return 1 - houseEdge;
  },

  /**
   * Winning payout for a given stake.
   * Minimum returned = stake + 1 (player always profits by at least 1 unit).
   */
  winPayout(stake: number, houseEdge: number): number {
    const multiplier = coinflipEngine.payoutMultiplier(houseEdge);
    return Math.max(stake + 1, Math.floor(stake * multiplier));
  },
};

// ---------------------------------------------------------------------------
// Dice
// ---------------------------------------------------------------------------

const diceEngine = {
  /**
   * Gross payout (total return including stake) for a winning dice bet.
   * grossPayout = floor(stake * (1 - houseEdge) / winProbability)
   * Minimum = stake + 1.
   */
  grossPayout(stake: number, houseEdge: number, winProbability: number): number {
    const raw = Math.floor((stake * (1 - houseEdge)) / winProbability);
    return Math.max(stake + 1, raw);
  },

  /**
   * Theoretical RTP = 1 - houseEdge.
   */
  theoreticalRTP(houseEdge: number): number {
    return 1 - houseEdge;
  },
};

// ---------------------------------------------------------------------------
// Blackjack
// ---------------------------------------------------------------------------

interface BlackjackRTPConfig {
  deckCount: number;
  dealerStandsOn: number;
  blackjackPayout: number;
}

const blackjackEngine = {
  /**
   * Approximate theoretical RTP using well-established rule-variation adjustments.
   *
   * Base: 6-deck, stand-soft-17, BJ pays 3:2 → RTP 0.9951
   * Each deck fewer than 6 adds ~0.03% to RTP: (6 - deckCount) * 0.0003
   * Hit soft 17 (dealerStandsOn = 18) adds ~0.2% to house edge: -0.002
   * 6:5 blackjack (payout = 1.25) adds ~1.3% to house edge: -0.013
   * Result clamped to [0.80, 1.00].
   */
  theoreticalRTP(config: BlackjackRTPConfig): number {
    const BASE_RTP = 0.9951;
    let rtp = BASE_RTP + (6 - config.deckCount) * 0.0003;

    if (config.dealerStandsOn === 18) {
      rtp -= 0.002;
    }

    if (config.blackjackPayout === 1.25) {
      rtp -= 0.013;
    }

    return Math.min(1.0, Math.max(0.8, rtp));
  },
};

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

const slotsEngine = {
  /**
   * Theoretical RTP calculated from symbol weights and paytable.
   *
   * For each winning combination (key format: "sym1-sym2-sym3"):
   *   P(combo) = ∏ (symbolWeight / totalWeight) for each reel position
   *   contribution = P(combo) * payoutMultiplier
   * RTP = Σ contributions
   */
  theoreticalRTP(config: SlotsConfig): number {
    const totalWeight = config.symbols.reduce((sum, s) => sum + s.weight, 0);
    const weightMap = new Map<string, number>(config.symbols.map((s) => [s.name, s.weight]));

    let rtp = 0;

    for (const [combo, payoutMultiplier] of Object.entries(config.paytable)) {
      const symbols = combo.split('-');
      let probability = 1;
      for (const sym of symbols) {
        const w = weightMap.get(sym) ?? 0;
        probability *= w / totalWeight;
      }
      rtp += probability * payoutMultiplier;
    }

    return rtp;
  },
};

// ---------------------------------------------------------------------------
// Poker (rake-only model, no house edge on outcomes)
// ---------------------------------------------------------------------------

const pokerEngine = {
  /**
   * Rake taken from a pot, in whole credits.
   * rake = min(floor(pot * rakePercent), rakeCap)
   */
  rakeAmount(pot: number, rakePercent: number, rakeCap: number): number {
    if (pot <= 0 || rakePercent <= 0) return 0;
    return Math.min(Math.floor(pot * rakePercent), rakeCap);
  },

  /**
   * Theoretical RTP for poker = 1 − rakePercent.
   * Hands are fair (cards are never manipulated); the house earns the rake,
   * so the rake rate is the realized house edge on pot contributions.
   */
  theoreticalRTP(rakePercent: number): number {
    return 1 - Math.min(Math.max(rakePercent, 0), 1);
  },
};

const horseRacingEngine = {
  /** Pari-mutuel RTP after the published commission, before integer rounding. */
  theoreticalRTP(commissionRate: number): number {
    return 1 - commissionRate;
  },
};

const predictionEngine = {
  /** Fee-adjusted notional RTP for a fully collateralized share trade. */
  theoreticalRTP(tradingFeeRate: number): number {
    return 1 - tradingFeeRate;
  },
};

const crashEngine = {
  /** Continuous crash distribution RTP is exactly one minus its edge. */
  theoreticalRTP(houseEdge: number): number {
    return 1 - houseEdge;
  },
};

// ---------------------------------------------------------------------------
// Top-level namespace export
// ---------------------------------------------------------------------------

export const HouseEdgeEngine = {
  roulette: rouletteEngine,
  coinflip: coinflipEngine,
  dice: diceEngine,
  blackjack: blackjackEngine,
  slots: slotsEngine,
  poker: pokerEngine,
  horseRacing: horseRacingEngine,
  prediction: predictionEngine,
  crash: crashEngine,
} as const;

// ---------------------------------------------------------------------------
// calculateTheoreticalRTP dispatcher
// ---------------------------------------------------------------------------

/**
 * Returns the theoretical RTP for a game given its slug and raw config object.
 * Config is parsed/validated with Zod before use; unknown slugs return 1.0.
 */
export function calculateTheoreticalRTP(gameSlug: string, config: unknown): number {
  switch (gameSlug) {
    case 'roulette': {
      // Roulette RTP is uniform across all bet types on a European wheel.
      rouletteConfigSchema.parse(config ?? {});
      return HouseEdgeEngine.roulette.theoreticalRTP();
    }

    case 'coinflip': {
      const parsed = coinflipConfigSchema.parse(config ?? {});
      const houseEdge = parsed.houseEdge;
      return HouseEdgeEngine.coinflip.theoreticalRTP(houseEdge);
    }

    case 'dice': {
      const parsed = diceConfigSchema.parse(config ?? {});
      return HouseEdgeEngine.dice.theoreticalRTP(parsed.houseEdge);
    }

    case 'blackjack': {
      const parsed = blackjackConfigSchema.parse(config ?? {});
      return HouseEdgeEngine.blackjack.theoreticalRTP({
        deckCount: parsed.deckCount,
        dealerStandsOn: parsed.dealerStandsOn,
        blackjackPayout: parsed.blackjackPayout,
      });
    }

    case 'slots': {
      const parsed = slotsConfigSchema.parse(config ?? {});
      return HouseEdgeEngine.slots.theoreticalRTP(parsed);
    }

    case 'poker': {
      const parsed = pokerConfigSchema.parse(config ?? {});
      return HouseEdgeEngine.poker.theoreticalRTP(parsed.rakePercent);
    }

    case 'horse-racing': {
      const parsed = horseRacingConfigSchema.parse(config ?? {});
      return HouseEdgeEngine.horseRacing.theoreticalRTP(parsed.commissionRate);
    }

    case 'prediction': {
      const parsed = predictionConfigSchema.parse(config ?? {});
      return HouseEdgeEngine.prediction.theoreticalRTP(parsed.tradingFeeRate);
    }

    case 'crash': {
      const parsed = crashConfigSchema.parse(config ?? {});
      return HouseEdgeEngine.crash.theoreticalRTP(parsed.houseEdge);
    }

    default:
      return 1.0;
  }
}
