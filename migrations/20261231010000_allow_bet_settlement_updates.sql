-- Blackjack updates the Bet row when a hand is doubled/split and when the
-- session settles. Poker also updates its Bet row as the hand progresses.
-- The immutable credit ledger remains protected by credittransaction_immutable;
-- Bet records must stay mutable for these supported game flows.
DROP TRIGGER IF EXISTS bet_immutable ON "Bet";
