-- Persistent horse-racing rounds and wagers. The public seed hash is stored
-- beside the server-only seed so completed races can be independently verified.
CREATE TABLE "HorseRace" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BETTING',
    "bettingEndsAt" TIMESTAMP(3) NOT NULL,
    "raceEndsAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "serverSeed" TEXT NOT NULL,
    "seedHash" TEXT NOT NULL,
    "horses" JSONB NOT NULL,
    "result" JSONB,
    "carryoverPools" JSONB NOT NULL DEFAULT '{}',
    "rolloverPools" JSONB NOT NULL DEFAULT '{}',
    "commissionRate" DOUBLE PRECISION NOT NULL DEFAULT 0.04,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HorseRace_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HorseRace_status_check" CHECK ("status" IN ('BETTING', 'RUNNING', 'FINISHED', 'CANCELLED')),
    CONSTRAINT "HorseRace_times_check" CHECK ("raceEndsAt" > "bettingEndsAt"),
    CONSTRAINT "HorseRace_commission_check" CHECK ("commissionRate" >= 0.02 AND "commissionRate" <= 0.06)
);

CREATE TABLE "HorseRaceBet" (
    "id" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "betType" TEXT NOT NULL,
    "selection" JSONB NOT NULL,
    "amount" INTEGER NOT NULL,
    "payout" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HorseRaceBet_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HorseRaceBet_type_check" CHECK ("betType" IN ('WIN', 'PLACE', 'SHOW', 'EXACTA')),
    CONSTRAINT "HorseRaceBet_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "HorseRaceBet_payout_check" CHECK ("payout" >= 0),
    CONSTRAINT "HorseRaceBet_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "HorseRace"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "HorseRaceBet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "HorseRaceBet_idempotencyKey_key" ON "HorseRaceBet"("idempotencyKey");
CREATE INDEX "HorseRace_status_createdAt_idx" ON "HorseRace"("status", "createdAt");
CREATE INDEX "HorseRace_createdAt_idx" ON "HorseRace"("createdAt");
CREATE INDEX "HorseRaceBet_raceId_betType_idx" ON "HorseRaceBet"("raceId", "betType");
CREATE INDEX "HorseRaceBet_userId_createdAt_idx" ON "HorseRaceBet"("userId", "createdAt");

-- Config rows are inserted idempotently so deployments preserve admin edits.
INSERT INTO "GameConfig"
  ("id", "gameSlug", "name", "isEnabled", "entryFee", "minBet", "maxBet", "payoutMultiplier", "customConfig", "updatedAt")
VALUES
  ('gameconfig_horse_racing', 'horse-racing', 'Horse Racing', true, 0, 10, 1000, 2,
   '{"bettingSeconds":30,"raceSeconds":14,"horseCount":6,"commissionRate":0.04,"horseWeights":{"silver-comet":22,"velvet-thunder":18,"golden-standard":20,"midnight-monarch":14,"desert-crown":14,"royal-tempest":12,"copper-comet":10,"imperial-star":10,"wild-card":10,"cinder-king":10},"maxPayoutExposure":100000}'::jsonb, now()),
  ('gameconfig_prediction', 'prediction', 'Prediction Exchange', true, 0, 1, 10000, 1,
   '{"tradingFeeRate":0.01,"maxOrderSize":10000,"minPrice":0.01,"maxPrice":0.99}'::jsonb, now()),
  ('gameconfig_crash', 'crash', 'Flightline', true, 0, 1, 1000, 1,
   '{"houseEdge":0.02,"maxMultiplier":1000,"bettingSeconds":8,"roundSeconds":60,"growthRate":0.12,"maxPayoutExposure":100000}'::jsonb, now())
ON CONFLICT ("gameSlug") DO NOTHING;

-- Server-authoritative Flightline rounds. The exact crash point and secret
-- remain server-only until the round is marked CRASHED.
CREATE TABLE "CrashRound" (
    "id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'BETTING',
    "bettingEndsAt" TIMESTAMP(3) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "crashedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "serverSeed" TEXT NOT NULL,
    "seedHash" TEXT NOT NULL,
    "crashPoint" DOUBLE PRECISION NOT NULL,
    "settings" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CrashRound_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CrashRound_status_check" CHECK ("status" IN ('BETTING', 'RUNNING', 'CRASHED')),
    CONSTRAINT "CrashRound_crashPoint_check" CHECK ("crashPoint" > 0)
);

CREATE TABLE "CrashBet" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "autoCashout" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "cashoutMultiplier" DOUBLE PRECISION,
    "payout" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CrashBet_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CrashBet_status_check" CHECK ("status" IN ('ACTIVE', 'CASHED_OUT', 'LOST')),
    CONSTRAINT "CrashBet_amount_check" CHECK ("amount" > 0),
    CONSTRAINT "CrashBet_payout_check" CHECK ("payout" >= 0),
    CONSTRAINT "CrashBet_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "CrashRound"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "CrashBet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "CrashBet_idempotencyKey_key" ON "CrashBet"("idempotencyKey");
CREATE UNIQUE INDEX "CrashBet_roundId_userId_key" ON "CrashBet"("roundId", "userId");
CREATE INDEX "CrashRound_status_createdAt_idx" ON "CrashRound"("status", "createdAt");
CREATE INDEX "CrashRound_createdAt_idx" ON "CrashRound"("createdAt");
CREATE INDEX "CrashBet_roundId_status_idx" ON "CrashBet"("roundId", "status");
CREATE INDEX "CrashBet_userId_createdAt_idx" ON "CrashBet"("userId", "createdAt");

-- Fully collateralized prediction exchange. A complete set is one position in
-- every outcome backed by 100 gold; one winning outcome contract redeems 100.
CREATE TABLE "PredictionMarket" (
    "id" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "resolutionSource" TEXT NOT NULL,
    "resolutionCriteria" TEXT NOT NULL,
    "resolutionEvidence" TEXT,
    "opensAt" TIMESTAMP(3),
    "closesAt" TIMESTAMP(3) NOT NULL,
    "resolutionDeadline" TIMESTAMP(3) NOT NULL,
    "disputeEndsAt" TIMESTAMP(3),
    "disputeReason" TEXT,
    "creatorId" TEXT NOT NULL,
    "resolverId" TEXT,
    "approvedById" TEXT,
    "winningOutcomeId" TEXT,
    "collateral" INTEGER NOT NULL DEFAULT 0,
    "volume" INTEGER NOT NULL DEFAULT 0,
    "feeCollected" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),
    CONSTRAINT "PredictionMarket_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PredictionMarket_status_check" CHECK ("status" IN ('DRAFT','OPEN','CLOSED','RESOLVING','DISPUTED','SETTLED','VOID')),
    CONSTRAINT "PredictionMarket_collateral_check" CHECK ("collateral" >= 0),
    CONSTRAINT "PredictionMarket_metrics_check" CHECK ("volume" >= 0 AND "feeCollected" >= 0),
    CONSTRAINT "PredictionMarket_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionMarket_resolverId_fkey" FOREIGN KEY ("resolverId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionMarket_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PredictionOutcome" (
    "id" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PredictionOutcome_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PredictionOutcome_marketId_fkey" FOREIGN KEY ("marketId") REFERENCES "PredictionMarket"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PredictionPosition" (
    "id" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "reservedQuantity" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PredictionPosition_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PredictionPosition_quantity_check" CHECK ("quantity" >= 0 AND "reservedQuantity" >= 0 AND "reservedQuantity" <= "quantity"),
    CONSTRAINT "PredictionPosition_marketId_fkey" FOREIGN KEY ("marketId") REFERENCES "PredictionMarket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionPosition_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "PredictionOutcome"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionPosition_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PredictionOrder" (
    "id" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "orderType" TEXT NOT NULL DEFAULT 'LIMIT',
    "limitPrice" INTEGER NOT NULL,
    "feeRate" DOUBLE PRECISION NOT NULL DEFAULT 0.01,
    "quantity" INTEGER NOT NULL,
    "remaining" INTEGER NOT NULL,
    "reservedGold" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PredictionOrder_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PredictionOrder_side_check" CHECK ("side" IN ('BUY','SELL')),
    CONSTRAINT "PredictionOrder_type_check" CHECK ("orderType" IN ('LIMIT','MARKET')),
    CONSTRAINT "PredictionOrder_price_check" CHECK ("limitPrice" >= 1 AND "limitPrice" <= 99),
    CONSTRAINT "PredictionOrder_feeRate_check" CHECK ("feeRate" >= 0.0025 AND "feeRate" <= 0.02),
    CONSTRAINT "PredictionOrder_quantity_check" CHECK ("quantity" > 0 AND "remaining" >= 0 AND "remaining" <= "quantity"),
    CONSTRAINT "PredictionOrder_reserved_check" CHECK ("reservedGold" >= 0),
    CONSTRAINT "PredictionOrder_status_check" CHECK ("status" IN ('OPEN','FILLED','CANCELLED')),
    CONSTRAINT "PredictionOrder_marketId_fkey" FOREIGN KEY ("marketId") REFERENCES "PredictionMarket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionOrder_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "PredictionOutcome"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PredictionTrade" (
    "id" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "outcomeId" TEXT NOT NULL,
    "buyOrderId" TEXT NOT NULL,
    "sellOrderId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "fee" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PredictionTrade_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PredictionTrade_price_check" CHECK ("price" >= 1 AND "price" <= 99),
    CONSTRAINT "PredictionTrade_quantity_check" CHECK ("quantity" > 0 AND "fee" >= 0),
    CONSTRAINT "PredictionTrade_marketId_fkey" FOREIGN KEY ("marketId") REFERENCES "PredictionMarket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionTrade_outcomeId_fkey" FOREIGN KEY ("outcomeId") REFERENCES "PredictionOutcome"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionTrade_buyOrderId_fkey" FOREIGN KEY ("buyOrderId") REFERENCES "PredictionOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionTrade_sellOrderId_fkey" FOREIGN KEY ("sellOrderId") REFERENCES "PredictionOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionTrade_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionTrade_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "PredictionAction" (
    "id" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PredictionAction_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PredictionAction_action_check" CHECK ("action" IN ('MINT','REDEEM')),
    CONSTRAINT "PredictionAction_quantity_check" CHECK ("quantity" > 0),
    CONSTRAINT "PredictionAction_marketId_fkey" FOREIGN KEY ("marketId") REFERENCES "PredictionMarket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PredictionAction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PredictionOutcome_marketId_label_key" ON "PredictionOutcome"("marketId", "label");
CREATE UNIQUE INDEX "PredictionPosition_outcomeId_userId_key" ON "PredictionPosition"("outcomeId", "userId");
CREATE UNIQUE INDEX "PredictionOrder_idempotencyKey_key" ON "PredictionOrder"("idempotencyKey");
CREATE UNIQUE INDEX "PredictionAction_idempotencyKey_key" ON "PredictionAction"("idempotencyKey");
CREATE INDEX "PredictionMarket_status_closesAt_idx" ON "PredictionMarket"("status", "closesAt");
CREATE INDEX "PredictionMarket_category_status_idx" ON "PredictionMarket"("category", "status");
CREATE INDEX "PredictionMarket_creatorId_createdAt_idx" ON "PredictionMarket"("creatorId", "createdAt");
CREATE INDEX "PredictionOutcome_marketId_sortOrder_idx" ON "PredictionOutcome"("marketId", "sortOrder");
CREATE INDEX "PredictionPosition_marketId_userId_idx" ON "PredictionPosition"("marketId", "userId");
CREATE INDEX "PredictionOrder_marketId_outcomeId_side_status_limitPrice_createdAt_idx" ON "PredictionOrder"("marketId", "outcomeId", "side", "status", "limitPrice", "createdAt");
CREATE INDEX "PredictionOrder_userId_status_createdAt_idx" ON "PredictionOrder"("userId", "status", "createdAt");
CREATE INDEX "PredictionTrade_marketId_createdAt_idx" ON "PredictionTrade"("marketId", "createdAt");
CREATE INDEX "PredictionTrade_outcomeId_createdAt_idx" ON "PredictionTrade"("outcomeId", "createdAt");
CREATE INDEX "PredictionAction_marketId_createdAt_idx" ON "PredictionAction"("marketId", "createdAt");
CREATE INDEX "PredictionAction_userId_createdAt_idx" ON "PredictionAction"("userId", "createdAt");
