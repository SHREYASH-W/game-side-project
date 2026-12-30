-- Reference data every Amplify branch needs out of the box.
-- Idempotent: never overwrites admin-edited game configs or platform settings.

INSERT INTO "GameConfig"
  ("id", "gameSlug", "name", "isEnabled", "entryFee", "minBet", "maxBet", "payoutMultiplier", "customConfig", "updatedAt")
VALUES
  ('gameconfig_roulette', 'roulette', 'Roulette', true, 0, 1, 1000, 2,
   '{"evenMoney": 2, "dozen": 3, "column": 3, "single": 36, "maxPayoutExposure": 100000}'::jsonb, now()),
  ('gameconfig_blackjack', 'blackjack', 'Blackjack', true, 0, 10, 500, 2,
   '{"deckCount": 6, "dealerStandsOn": 17, "blackjackPayout": 1.5}'::jsonb, now()),
  ('gameconfig_slots', 'slots', 'Slot Machine', true, 0, 1, 500, 2,
   '{"symbols": [{"name": "🍒", "weight": 30}, {"name": "🍋", "weight": 25}, {"name": "🔔", "weight": 20}, {"name": "⭐", "weight": 15}, {"name": "💎", "weight": 10}], "paytable": {"🍒-🍒-🍒": 10, "🍋-🍋-🍋": 12, "🔔-🔔-🔔": 18, "⭐-⭐-⭐": 32, "💎-💎-💎": 250}, "jackpot": {"enabled": true, "seed": 10000, "contributionRate": 0.01}, "maxPayoutExposure": 100000}'::jsonb, now()),
  ('gameconfig_dice', 'dice', 'Dice', true, 0, 100, 1000, 2,
   '{"diceCount": 2, "sides": 6, "houseEdge": 0.02, "maxPayoutExposure": 100000}'::jsonb, now()),
  ('gameconfig_coinflip', 'coinflip', 'Coin Flip', true, 0, 100, 1000, 1.96,
   '{"houseEdge": 0.02, "payoutMultiplier": 1.96, "maxPayoutExposure": 100000}'::jsonb, now()),
  ('gameconfig_poker', 'poker', 'Poker', true, 0, 10, 200, 2,
   '{"smallBlind": 5, "bigBlind": 10, "maxSeats": 6, "minBuyIn": 100, "maxBuyIn": 10000, "rakePercent": 0.05, "rakeCap": 50, "maxPayoutExposure": 100000}'::jsonb, now())
ON CONFLICT ("gameSlug") DO NOTHING;

INSERT INTO "PlatformSetting" ("key", "value", "updatedAt")
VALUES
  ('initialRegistrationCredits', '0'::jsonb, now()),
  ('minimumBalance', '0'::jsonb, now()),
  ('maximumBalance', '1000000'::jsonb, now()),
  ('casinoReserve', '1000000'::jsonb, now()),
  ('reserveThreshold', '10000'::jsonb, now())
ON CONFLICT ("key") DO NOTHING;
