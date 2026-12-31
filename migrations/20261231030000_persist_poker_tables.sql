-- Persist poker table state in Amplify Postgres. Next.js serverless instances
-- do not share process memory, so an in-memory Map cannot back multiplayer tables.
CREATE TABLE "PokerTable" (
    "id" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "joinCode" TEXT,
    "maxSeats" INTEGER NOT NULL,
    "smallBlind" INTEGER NOT NULL,
    "bigBlind" INTEGER NOT NULL,
    "rakePercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rakeCap" INTEGER NOT NULL DEFAULT 0,
    "state" JSONB NOT NULL,
    "chat" JSONB NOT NULL DEFAULT '[]',
    "liabilityDeducted" INTEGER NOT NULL DEFAULT 0,
    "liabilityRefunded" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PokerTable_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PokerTable_joinCode_key" ON "PokerTable"("joinCode");
CREATE INDEX "PokerTable_isPrivate_createdAt_idx" ON "PokerTable"("isPrivate", "createdAt");
