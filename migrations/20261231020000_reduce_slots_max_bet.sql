-- A 500-credit wager at the top 250x paytable line plus the 10,000-credit
-- seeded jackpot can expose 135,000 credits, above the 100,000 exposure cap.
-- Lower the default ceiling to 350 (97,500 worst case at the seeded jackpot).
UPDATE "GameConfig"
SET "maxBet" = 350,
    "updatedAt" = now()
WHERE "gameSlug" = 'slots'
  AND "maxBet" > 350;
