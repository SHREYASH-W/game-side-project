-- AlterTable: remove consecutiveLosses from PlayerProfile
ALTER TABLE "PlayerProfile" DROP COLUMN IF EXISTS "consecutiveLosses";

-- AlterTable: add theoreticalRTP and actualRTP to GameConfig
ALTER TABLE "GameConfig" ADD COLUMN IF NOT EXISTS "theoreticalRTP" DECIMAL(10,4);
ALTER TABLE "GameConfig" ADD COLUMN IF NOT EXISTS "actualRTP" DECIMAL(10,4);
