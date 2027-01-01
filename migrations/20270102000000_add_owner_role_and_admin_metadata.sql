-- Add the OWNER role and administrator hierarchy metadata to User.
-- Kept in its own migration so the new enum value is committed before later
-- migrations reference it.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'OWNER';

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "promotedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "promotedById" TEXT,
  ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'User_promotedById_fkey'
  ) THEN
    ALTER TABLE "User"
      ADD CONSTRAINT "User_promotedById_fkey"
      FOREIGN KEY ("promotedById") REFERENCES "User"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
