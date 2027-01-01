import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { recordAdminAction } from '@/lib/admin-audit';
import { roundRtp } from '@/lib/analytics';
import { assertSameOrigin } from '@/lib/csrf';
import {
  blackjackConfigSchema,
  coinflipConfigSchema,
  diceConfigSchema,
  parseGameCustomConfig,
  pokerConfigSchema,
  rouletteConfigSchema,
  slotsConfigSchema,
  horseRacingConfigSchema,
  predictionConfigSchema,
  crashConfigSchema,
} from '@/lib/games/config';
import { calculateTheoreticalRTP } from '@/lib/games/engine';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

const patchSchema = z.object({
  gameSlug: z.string().min(1),
  patch: z.object({
    isEnabled: z.boolean().optional(),
    entryFee: z.number().int().min(0).optional(),
    minBet: z.number().int().min(0).optional(),
    maxBet: z.number().int().min(0).optional(),
    payoutMultiplier: z.number().min(0.1).max(100).optional(),
    customConfig: z.record(z.unknown()).optional(),
  }),
});

class ParseConfigError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'ParseConfigError';
  }
}

function reParseCustomConfig(slug: string, merged: unknown): unknown {
  try {
    switch (slug) {
      case 'roulette':
        return rouletteConfigSchema.parse(merged);
      case 'blackjack':
        return blackjackConfigSchema.parse(merged);
      case 'slots':
        return slotsConfigSchema.parse(merged);
      case 'dice':
        return diceConfigSchema.parse(merged);
      case 'coinflip':
        return coinflipConfigSchema.parse(merged);
      case 'poker':
        return pokerConfigSchema.parse(merged);
      case 'horse-racing':
        return horseRacingConfigSchema.parse(merged);
      case 'prediction':
        return predictionConfigSchema.parse(merged);
      case 'crash':
        return crashConfigSchema.parse(merged);
      default:
        return merged;
    }
  } catch (err) {
    throw new ParseConfigError(err);
  }
}

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const configs = await prisma.gameConfig.findMany({
    orderBy: { gameSlug: 'asc' },
    select: {
      id: true,
      gameSlug: true,
      name: true,
      isEnabled: true,
      entryFee: true,
      minBet: true,
      maxBet: true,
      payoutMultiplier: true,
      customConfig: true,
      theoreticalRTP: true,
      actualRTP: true,
      updatedByAdminId: true,
      updatedAt: true,
    },
  });

  // Strip any secret fields — customConfig is returned as-is (admin view)
  return NextResponse.json({ configs });
}

export async function PUT(request: NextRequest) {
  try {
    assertSameOrigin(request);
  } catch (resp) {
    return resp as Response;
  }

  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const admin = guard.user;

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { gameSlug, patch } = parsed.data;

  const existing = await prisma.gameConfig.findUnique({ where: { gameSlug } });
  if (!existing) {
    return NextResponse.json({ error: 'unknown_game_slug' }, { status: 404 });
  }

  // Merge customConfig per top-level key
  let newCustomConfig: unknown = existing.customConfig;
  if (patch.customConfig !== undefined) {
    const existingObj =
      existing.customConfig && typeof existing.customConfig === 'object' && !Array.isArray(existing.customConfig)
        ? (existing.customConfig as Record<string, unknown>)
        : {};
    const merged = { ...existingObj, ...patch.customConfig };
    try {
      newCustomConfig = reParseCustomConfig(gameSlug, merged);
    } catch (e: unknown) {
      if (e instanceof ParseConfigError) {
        return NextResponse.json(
          { error: 'invalid_custom_config', message: e.message },
          { status: 400 },
        );
      }
      throw e;
    }
  }

  // Re-derive the stored theoretical RTP from the merged customConfig so the
  // persisted value always mirrors the live math the games actually run.
  const mergedParsedConfig = parseGameCustomConfig(gameSlug, newCustomConfig);

  const updateData: Record<string, unknown> = {
    updatedByAdminId: admin.id,
    customConfig: newCustomConfig,
    theoreticalRTP: roundRtp(calculateTheoreticalRTP(gameSlug, mergedParsedConfig)),
  };
  if (patch.isEnabled !== undefined) updateData.isEnabled = patch.isEnabled;
  if (patch.entryFee !== undefined) updateData.entryFee = patch.entryFee;
  if (patch.minBet !== undefined) updateData.minBet = patch.minBet;
  if (patch.maxBet !== undefined) updateData.maxBet = patch.maxBet;
  if (patch.payoutMultiplier !== undefined) updateData.payoutMultiplier = patch.payoutMultiplier;

  const updated = await prisma.gameConfig.update({
    where: { gameSlug },
    data: updateData,
    select: {
      id: true,
      gameSlug: true,
      name: true,
      isEnabled: true,
      entryFee: true,
      minBet: true,
      maxBet: true,
      payoutMultiplier: true,
      customConfig: true,
      theoreticalRTP: true,
      actualRTP: true,
      updatedAt: true,
    },
  });

  await recordAdminAction(admin.id, 'GAME_CONFIG_UPDATE', { gameSlug, patch });

  return NextResponse.json({ config: updated });
}
