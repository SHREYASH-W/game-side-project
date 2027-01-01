-- Promote the single existing administrator account (the seeded owner) to
-- OWNER, enforce a single-owner database invariant, and add the YES/NO
-- pari-mutuel prediction game tables.

UPDATE "User"
SET
  "role" = 'OWNER',
  "promotedAt" = COALESCE("promotedAt", "createdAt")
WHERE "id" = (
  SELECT "id"
  FROM "User"
  WHERE "role" = 'ADMIN'
    AND NOT EXISTS (SELECT 1 FROM "User" WHERE "role" = 'OWNER')
  ORDER BY "createdAt" ASC
  LIMIT 1
);

-- At most one OWNER account can exist.
CREATE UNIQUE INDEX IF NOT EXISTS "User_single_owner_idx"
  ON "User" ("role")
  WHERE "role" = 'OWNER';

CREATE TABLE IF NOT EXISTS "PredictionEvents" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "yesCriteria" TEXT NOT NULL,
  "noCriteria" TEXT NOT NULL,
  "resolutionSource" TEXT NOT NULL,
  "opensAt" TIMESTAMP(3) NOT NULL,
  "closesAt" TIMESTAMP(3) NOT NULL,
  "resolutionDeadline" TIMESTAMP(3) NOT NULL,
  "commissionRate" DOUBLE PRECISION NOT NULL DEFAULT 0.04,
  "minBet" INTEGER,
  "maxBet" INTEGER,
  "maxTotalStakePerUser" INTEGER,
  "maxTotalPool" INTEGER,
  "winningSide" TEXT,
  "resolutionNotes" TEXT,
  "voidReason" TEXT,
  "createdById" TEXT NOT NULL,
  "resolvedById" TEXT,
  "publishedAt" TIMESTAMP(3),
  "closedAt" TIMESTAMP(3),
  "resolvedAt" TIMESTAMP(3),
  "settledAt" TIMESTAMP(3),
  "firstBetAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PredictionEvents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PredictionEvents_status_check" CHECK ("status" IN ('DRAFT','OPEN','PAUSED','CLOSED','RESOLVING','SETTLED','VOID')),
  CONSTRAINT "PredictionEvents_winningSide_check" CHECK ("winningSide" IS NULL OR "winningSide" IN ('YES','NO')),
  CONSTRAINT "PredictionEvents_commission_check" CHECK ("commissionRate" >= 0.02 AND "commissionRate" <= 0.08),
  CONSTRAINT "PredictionEvents_limits_check" CHECK (
    ("minBet" IS NULL OR "minBet" > 0) AND
    ("maxBet" IS NULL OR "maxBet" > 0) AND
    ("maxTotalStakePerUser" IS NULL OR "maxTotalStakePerUser" > 0) AND
    ("maxTotalPool" IS NULL OR "maxTotalPool" > 0) AND
    ("minBet" IS NULL OR "maxBet" IS NULL OR "minBet" <= "maxBet")
  ),
  CONSTRAINT "PredictionEvents_deadlines_check" CHECK ("opensAt" < "closesAt" AND "closesAt" < "resolutionDeadline"),
  CONSTRAINT "PredictionEvents_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PredictionEvents_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PredictionEvents_status_closesAt_idx" ON "PredictionEvents"("status", "closesAt");
CREATE INDEX IF NOT EXISTS "PredictionEvents_category_status_idx" ON "PredictionEvents"("category", "status");
CREATE INDEX IF NOT EXISTS "PredictionEvents_createdById_createdAt_idx" ON "PredictionEvents"("createdById", "createdAt");

CREATE TABLE IF NOT EXISTS "PredictionPools" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "side" TEXT NOT NULL,
  "totalStaked" INTEGER NOT NULL DEFAULT 0,
  "betCount" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PredictionPools_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PredictionPools_side_check" CHECK ("side" IN ('YES','NO')),
  CONSTRAINT "PredictionPools_amounts_check" CHECK ("totalStaked" >= 0 AND "betCount" >= 0),
  CONSTRAINT "PredictionPools_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "PredictionEvents"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PredictionPools_eventId_side_key" ON "PredictionPools"("eventId", "side");

CREATE TABLE IF NOT EXISTS "PredictionBets" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "side" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "payout" INTEGER NOT NULL DEFAULT 0,
  "idempotencyKey" TEXT NOT NULL,
  "settledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PredictionBets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PredictionBets_side_check" CHECK ("side" IN ('YES','NO')),
  CONSTRAINT "PredictionBets_status_check" CHECK ("status" IN ('ACTIVE','WON','LOST','VOID')),
  CONSTRAINT "PredictionBets_amount_check" CHECK ("amount" > 0 AND "payout" >= 0),
  CONSTRAINT "PredictionBets_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "PredictionEvents"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PredictionBets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PredictionBets_idempotencyKey_key" ON "PredictionBets"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "PredictionBets_eventId_side_idx" ON "PredictionBets"("eventId", "side");
CREATE INDEX IF NOT EXISTS "PredictionBets_eventId_userId_idx" ON "PredictionBets"("eventId", "userId");
CREATE INDEX IF NOT EXISTS "PredictionBets_userId_createdAt_idx" ON "PredictionBets"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "PredictionSettlements" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "refunded" BOOLEAN NOT NULL DEFAULT false,
  "totalPool" INTEGER NOT NULL,
  "houseFee" INTEGER NOT NULL,
  "distributablePool" INTEGER NOT NULL,
  "totalWinningStake" INTEGER NOT NULL DEFAULT 0,
  "paidOutTotal" INTEGER NOT NULL DEFAULT 0,
  "refundedTotal" INTEGER NOT NULL DEFAULT 0,
  "commissionRate" DOUBLE PRECISION NOT NULL,
  "notes" TEXT,
  "settledById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PredictionSettlements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PredictionSettlements_outcome_check" CHECK ("outcome" IN ('YES','NO','VOID')),
  CONSTRAINT "PredictionSettlements_amounts_check" CHECK (
    "totalPool" >= 0 AND "houseFee" >= 0 AND "distributablePool" >= 0 AND
    "totalWinningStake" >= 0 AND "paidOutTotal" >= 0 AND "refundedTotal" >= 0
  ),
  CONSTRAINT "PredictionSettlements_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "PredictionEvents"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PredictionSettlements_settledById_fkey" FOREIGN KEY ("settledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "PredictionSettlements_eventId_key" ON "PredictionSettlements"("eventId");

CREATE TABLE IF NOT EXISTS "PredictionAdminActions" (
  "id" TEXT NOT NULL,
  "eventId" TEXT,
  "adminId" TEXT,
  "action" TEXT NOT NULL,
  "details" JSONB NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "PredictionAdminActions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PredictionAdminActions_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "PredictionEvents"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PredictionAdminActions_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PredictionAdminActions_eventId_createdAt_idx" ON "PredictionAdminActions"("eventId", "createdAt");
CREATE INDEX IF NOT EXISTS "PredictionAdminActions_adminId_createdAt_idx" ON "PredictionAdminActions"("adminId", "createdAt");

-- Move the prediction game config off the retired exchange configuration.
UPDATE "GameConfig"
SET
  "name" = 'Prediction',
  "customConfig" = '{"commissionRate":0.04,"categories":["POLITICS","MILITARY","ECONOMY","WORLD EVENTS","COMMUNITY"]}'::jsonb,
  "minBet" = 1,
  "maxBet" = 10000,
  "theoreticalRTP" = 0.9600
WHERE "gameSlug" = 'prediction';
