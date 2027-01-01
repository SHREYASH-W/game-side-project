import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { randomBytes } from 'crypto';

import { checkCsrf } from '@/lib/csrf';
import { isAdminRole, requirePlayer } from '@/lib/session-guards';
import { getGameConfig, pokerConfigSchema } from '@/lib/games/config';
import { createPersistentPokerTable, listPersistentPublicTables } from '@/lib/games/poker/durable-store';
import { mapGameError } from '@/lib/games/response';

function generateTableId(): string {
  return `tbl_${randomBytes(6).toString('hex')}`;
}

function generateJoinCode(): string {
  return randomBytes(4).toString('hex').toUpperCase();
}

const createTableSchema = z.object({
  name: z.string().min(1).max(50),
  isPrivate: z.boolean().default(false),
  buyIn: z.number().int().positive(),
});

export async function GET() {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const tables = await listPersistentPublicTables(guard.user.id, isAdminRole(guard.user.role));
    return NextResponse.json({ tables });
  } catch (err) {
    return mapGameError(err);
  }
}

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { user } = guard;

    const config = await getGameConfig('poker');
    const pokerConfig = pokerConfigSchema.parse(config.parsedConfig);

    const body = await request.json().catch(() => null);
    const parsed = createTableSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { name, isPrivate, buyIn } = parsed.data;

    if (buyIn < pokerConfig.minBuyIn) {
      return NextResponse.json(
        { error: 'buy_in_too_small', message: `Minimum buy-in is ${pokerConfig.minBuyIn}` },
        { status: 400 },
      );
    }
    if (buyIn > pokerConfig.maxBuyIn) {
      return NextResponse.json(
        { error: 'buy_in_too_large', message: `Maximum buy-in is ${pokerConfig.maxBuyIn}` },
        { status: 400 },
      );
    }

    const joinCode = isPrivate ? generateJoinCode() : undefined;

    const table = await createPersistentPokerTable({
      id: generateTableId(),
      createdByUserId: user.id,
      name,
      isPrivate,
      joinCode,
      maxSeats: pokerConfig.maxSeats,
      smallBlind: pokerConfig.smallBlind,
      bigBlind: pokerConfig.bigBlind,
      rakePercent: pokerConfig.rakePercent,
      rakeCap: pokerConfig.rakeCap,
    });

    return NextResponse.json({
      tableId: table.id,
      name: table.name,
      isPrivate: table.isPrivate,
      joinCode: table.joinCode,
      maxSeats: table.maxSeats,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
