-- The crash bet exposure check multiplies the stake by the 1000x max
-- multiplier, so a 100000 cap silently rejected every bet above 100 gold
-- even though the game allows a 1000 gold max bet. Raise the cap to cover
-- maxBet x maxMultiplier per bet with headroom for concurrent bets.
UPDATE "GameConfig"
SET "customConfig" = jsonb_set("customConfig"::jsonb, '{maxPayoutExposure}', '10000000'::jsonb)
WHERE "gameSlug" = 'crash';
