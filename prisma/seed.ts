import * as fs from 'node:fs';
import * as path from 'node:path';
import bcrypt from 'bcryptjs';
import { Role, TxType, UserStatus } from '@prisma/client';

import { createScriptPrisma } from '../src/lib/prisma';

// Load .env from the repo root as a fallback when running locally with plain
// `tsx`. Values explicitly supplied by the shell or Amplify CLI always win.
function loadDotEnv(): void {
  const envPath = path.resolve(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv();

const GAME_CONFIGS = [
  {
    gameSlug: 'roulette',
    name: 'Roulette',
    entryFee: 0,
    minBet: 1,
    maxBet: 1000,
    payoutMultiplier: 2,
    customConfig: {
      evenMoney: 2,
      dozen: 3,
      column: 3,
      single: 36,
      maxPayoutExposure: 100000,
    },
  },
  {
    gameSlug: 'blackjack',
    name: 'Blackjack',
    entryFee: 0,
    minBet: 10,
    maxBet: 500,
    payoutMultiplier: 2,
    customConfig: {
      deckCount: 6,
      dealerStandsOn: 17,
      blackjackPayout: 1.5,
    },
  },
  {
    gameSlug: 'slots',
    name: 'Slot Machine',
    entryFee: 0,
    minBet: 1,
    maxBet: 350,
    payoutMultiplier: 2,
    customConfig: {
      // Schema-shaped symbol weights and paytable; multipliers are tuned so
      // the theoretical RTP from these weights lands on the ~96% target
      // (Σ (weight/total)³ × multiplier = 0.9595).
      symbols: [
        { name: '🍒', weight: 30 },
        { name: '🍋', weight: 25 },
        { name: '🔔', weight: 20 },
        { name: '⭐', weight: 15 },
        { name: '💎', weight: 10 },
      ],
      paytable: {
        '🍒-🍒-🍒': 10,
        '🍋-🍋-🍋': 12,
        '🔔-🔔-🔔': 18,
        '⭐-⭐-⭐': 32,
        '💎-💎-💎': 250,
      },
      jackpot: { enabled: true, seed: 10000, contributionRate: 0.01 },
      maxPayoutExposure: 100000,
    },
  },
  {
    gameSlug: 'dice',
    name: 'Dice',
    entryFee: 0,
    // Integer-credit payout flooring loses up to one credit per winning roll,
    // so the minimum stake keeps that artifact inside ~1% of realized RTP.
    minBet: 100,
    maxBet: 1000,
    payoutMultiplier: 2,
    customConfig: {
      diceCount: 2,
      sides: 6,
      houseEdge: 0.02,
      maxPayoutExposure: 100000,
    },
  },
  {
    gameSlug: 'coinflip',
    name: 'Coin Flip',
    entryFee: 0,
    // The 1.96× multiplier pays exactly at stakes that are multiples of 25;
    // a 100-credit floor keeps integer rounding inside ~0.5% of realized RTP.
    minBet: 100,
    maxBet: 1000,
    payoutMultiplier: 1.96,
    customConfig: {
      houseEdge: 0.02,
      payoutMultiplier: 1.96,
      maxPayoutExposure: 100000,
    },
  },
  {
    gameSlug: 'poker',
    name: 'Poker',
    entryFee: 0,
    minBet: 10,
    maxBet: 200,
    payoutMultiplier: 2,
    customConfig: {
      smallBlind: 5,
      bigBlind: 10,
      maxSeats: 6,
      minBuyIn: 100,
      maxBuyIn: 10000,
      rakePercent: 0.05,
      rakeCap: 50,
      maxPayoutExposure: 100000,
    },
  },
  {
    gameSlug: 'horse-racing',
    name: 'Horse Racing',
    entryFee: 0,
    minBet: 10,
    maxBet: 1000,
    payoutMultiplier: 2,
    customConfig: { bettingSeconds: 30, raceSeconds: 14, horseCount: 6, commissionRate: 0.04, horseWeights: { 'silver-comet': 22, 'velvet-thunder': 18, 'golden-standard': 20, 'midnight-monarch': 14, 'desert-crown': 14, 'royal-tempest': 12, 'copper-comet': 10, 'imperial-star': 10, 'wild-card': 10, 'cinder-king': 10 }, maxPayoutExposure: 100000 },
  },
  {
    gameSlug: 'prediction',
    name: 'Prediction Exchange',
    entryFee: 0,
    minBet: 1,
    maxBet: 10000,
    payoutMultiplier: 1,
    customConfig: { tradingFeeRate: 0.01, maxOrderSize: 10000, minPrice: 0.01, maxPrice: 0.99 },
  },
  {
    gameSlug: 'crash',
    name: 'Flightline',
    entryFee: 0,
    minBet: 1,
    maxBet: 1000,
    payoutMultiplier: 1,
    customConfig: { houseEdge: 0.02, maxMultiplier: 1000, bettingSeconds: 8, roundSeconds: 60, growthRate: 0.12, maxPayoutExposure: 100000 },
  },
];

type PlayerSeed = {
  username: string;
  email: string;
  password: string;
  status: UserStatus;
};

const PLAYERS: PlayerSeed[] = [
  { username: 'player_one', email: 'player_one@parlamentum.local', password: 'Player#1234', status: UserStatus.PENDING },
  { username: 'player_two', email: 'player_two@parlamentum.local', password: 'Player#1234', status: UserStatus.PENDING },
  { username: 'player_three', email: 'player_three@parlamentum.local', password: 'Player#1234', status: UserStatus.PENDING },
  { username: 'player_zero', email: 'player_zero@parlamentum.local', password: 'Player#1234', status: UserStatus.APPROVED },
];

const PLATFORM_SETTINGS = [
  { key: 'initialRegistrationCredits', value: 0 },
  { key: 'minimumBalance', value: 0 },
  { key: 'maximumBalance', value: 1000000 },
  // House reserve capital backing payouts, and the level below which the
  // admin reserve warning fires (see RiskEngine.checkReserveThreshold).
  { key: 'casinoReserve', value: 1000000 },
  { key: 'reserveThreshold', value: 10000 },
];

async function main(prisma: import('@prisma/client').PrismaClient): Promise<void> {
  const adminUsername = process.env.ADMIN_USERNAME;
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminUsername || !adminEmail || !adminPassword) {
    throw new Error(
      'Missing ADMIN_USERNAME, ADMIN_EMAIL or ADMIN_PASSWORD environment variables; refusing to seed.',
    );
  }

  const adminHash = await bcrypt.hash(adminPassword, 12);

  const owner = await prisma.user.upsert({
    where: { username: adminUsername },
    update: {
      email: adminEmail,
      role: Role.ADMIN,
      status: UserStatus.APPROVED,
      passwordHash: adminHash,
    },
    create: {
      username: adminUsername,
      email: adminEmail,
      passwordHash: adminHash,
      role: Role.ADMIN,
      status: UserStatus.APPROVED,
    },
  });

  await prisma.playerProfile.upsert({
    where: { userId: owner.id },
    update: { displayName: owner.username },
    create: { userId: owner.id, displayName: owner.username },
  });

  await prisma.creditBalance.upsert({
    where: { userId: owner.id },
    update: { balance: 0 },
    create: { userId: owner.id, balance: 0 },
  });

  for (const config of GAME_CONFIGS) {
    await prisma.gameConfig.upsert({
      where: { gameSlug: config.gameSlug },
      update: {
        name: config.name,
        entryFee: config.entryFee,
        minBet: config.minBet,
        maxBet: config.maxBet,
        payoutMultiplier: config.payoutMultiplier,
        customConfig: config.customConfig,
      },
      create: {
        gameSlug: config.gameSlug,
        name: config.name,
        isEnabled: true,
        entryFee: config.entryFee,
        minBet: config.minBet,
        maxBet: config.maxBet,
        payoutMultiplier: config.payoutMultiplier,
        customConfig: config.customConfig,
      },
    });
  }

  for (const setting of PLATFORM_SETTINGS) {
    await prisma.platformSetting.upsert({
      where: { key: setting.key },
      update: { value: setting.value },
      create: { key: setting.key, value: setting.value },
    });
  }

  const playerHash = await bcrypt.hash('Player#1234', 12);

  for (const player of PLAYERS) {
    const user = await prisma.user.upsert({
      where: { username: player.username },
      update: { status: player.status },
      create: {
        username: player.username,
        email: player.email,
        passwordHash: playerHash,
        role: Role.PLAYER,
        status: player.status,
      },
    });

    await prisma.playerProfile.upsert({
      where: { userId: user.id },
      update: { displayName: user.username },
      create: { userId: user.id, displayName: user.username },
    });

    const balance = await prisma.creditBalance.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id, balance: 0 },
    });

    if (player.username === 'player_zero') {
      const allocationKey = `seed-allocation-${user.id}`;
      const existing = await prisma.creditTransaction.findUnique({
        where: { idempotencyKey: allocationKey },
      });
      if (!existing) {
        const target = balance.balance === 0 ? { previous: 0, next: 5000 } : null;
        if (target) {
          await prisma.creditTransaction.create({
            data: {
              userId: user.id,
              amount: 5000,
              type: TxType.ALLOCATION,
              previousBalance: target.previous,
              newBalance: target.next,
              adminId: owner.id,
              reason: 'Seed allocation: initial credits for smoke testing',
              idempotencyKey: allocationKey,
            },
          });
          await prisma.creditBalance.update({
            where: { userId: user.id },
            data: { balance: target.next },
          });
        }
      }
    }
  }

  console.log('Seed complete: owner admin, 9 game configs, platform settings, 4 example players.');
}

async function run(): Promise<void> {
  const { client: prisma, close } = await createScriptPrisma();
  try {
    await main(prisma);
    // Recompute and persist each game's theoretical RTP from the live config.
    const { refreshTheoreticalRtp } = await import('../src/lib/analytics');
    await refreshTheoreticalRtp(undefined, prisma);
  } finally {
    await close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
