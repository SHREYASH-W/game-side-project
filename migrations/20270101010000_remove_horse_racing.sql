-- Horse Racing was removed from the app. Delete its game config row (so it
-- no longer appears in the lobby / admin games lists) and drop its tables.
DELETE FROM "GameConfig" WHERE "gameSlug" = 'horse-racing';

DROP TABLE IF EXISTS "HorseRaceBet";
DROP TABLE IF EXISTS "HorseRace";
