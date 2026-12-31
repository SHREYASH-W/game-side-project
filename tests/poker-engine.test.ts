import { describe, it, expect } from 'vitest';
import { PokerTable, PokerError } from '../src/lib/games/poker/engine';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeTable(opts?: { maxSeats?: number }): PokerTable {
  return new PokerTable({
    id: 'test-table',
    name: 'Test',
    isPrivate: false,
    maxSeats: opts?.maxSeats ?? 6,
    smallBlind: 5,
    bigBlind: 10,
    // identity shuffle so deck order is deterministic (last card dealt first)
    shuffleFn: <T>(arr: T[]) => arr.slice(),
  });
}

/** Returns the seat whose seatIndex matches table.currentPlayerIndex. */
function currentSeat(table: PokerTable) {
  const seat = table.seatFor(
    table.activeSeats().find((s) => s.seatIndex === table.currentPlayerIndex)?.userId ?? '',
  );
  if (!seat) throw new Error(`No seat found for currentPlayerIndex ${table.currentPlayerIndex}`);
  return seat;
}

// ---------------------------------------------------------------------------
// join / leave
// ---------------------------------------------------------------------------

describe('PokerTable — join and leave', () => {
  it('allows two players to join', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    expect(table.activeSeats()).toHaveLength(2);
  });

  it('throws when joining twice with same userId', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    expect(() => table.join('alice', 'Alice', 1000)).toThrow(PokerError);
  });

  it('allows leaving', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.leave('alice');
    expect(table.activeSeats()).toHaveLength(0);
  });

  it('rehydrates a serialized table with the same game state', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const persisted = JSON.parse(JSON.stringify(table.toState()));
    const restored = PokerTable.fromState(persisted, { smallBlind: 5, bigBlind: 10 });

    expect(restored.toState()).toEqual(table.toState());
    expect(restored.snapshot('alice')).toEqual(table.snapshot('alice'));
  });
});

// ---------------------------------------------------------------------------
// startHand
// ---------------------------------------------------------------------------

describe('PokerTable — startHand', () => {
  it('requires at least 2 players', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    expect(() => table.startHand()).toThrow(PokerError);
  });

  it('deals 2 hole cards to each player', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    for (const seat of table.activeSeats()) {
      expect(seat.holeCards).toHaveLength(2);
    }
  });

  it('posts blinds and reduces stacks', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    // Total stacks should be reduced by SB + BB
    const totalStacks = table.activeSeats().reduce((s, seat) => s + seat.stack, 0);
    expect(totalStacks).toBe(2000 - 5 - 10);
  });

  it('sets phase to preflop', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();
    expect(table.phase).toBe('preflop');
  });

  it('increments handNo on each start', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();
    expect(table.handNo).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// fold preflop awards pot
// ---------------------------------------------------------------------------

describe('PokerTable — fold preflop awards pot', () => {
  it('folding preflop awards the pot to the remaining player', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const cp = currentSeat(table);
    const pot = Object.values(table.potContributions).reduce((a, b) => a + b, 0);
    const other = table.activeSeats().find((s) => s.userId !== cp.userId)!;
    const otherStackBefore = other.stack;

    // Current player folds — only one remains
    table.act(cp.userId, 'fold');

    expect(table.phase).toBe('showdown');

    const otherAfter = table.seatFor(other.userId)!;
    expect(otherAfter.stack).toBe(otherStackBefore + pot);
    expect(table.lastShowdownResult?.pots[0]?.winnerIds).toEqual([other.userId]);
  });

  it('force-folds a disconnected current player and records the winner', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const departing = currentSeat(table);
    const winner = table.activeSeats().find((seat) => seat.userId !== departing.userId)!;
    const pot = Object.values(table.potContributions).reduce((sum, amount) => sum + amount, 0);
    const winnerStack = winner.stack;

    table.forceFold(departing.userId);

    expect(table.phase).toBe('showdown');
    expect(winner.stack).toBe(winnerStack + pot);
    expect(table.lastShowdownResult?.pots[0]?.winnerIds).toEqual([winner.userId]);
  });
});

// ---------------------------------------------------------------------------
// full hand through showdown (stack math)
// ---------------------------------------------------------------------------

describe('PokerTable — full hand through showdown', () => {
  it('two-player call→check all streets → showdown → stack math exact', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const totalStart =
      table.activeSeats().reduce((s, seat) => s + seat.stack, 0) +
      Object.values(table.potContributions).reduce((a, b) => a + b, 0);

    let iters = 0;
    while (table.phase !== 'showdown' && iters < 100) {
      iters++;
      const cp = currentSeat(table);
      const contrib = table.streetContributions[cp.userId] ?? 0;
      const callAmt = Math.max(0, table.currentBet - contrib);

      if (callAmt > 0 && cp.stack > 0) {
        table.act(cp.userId, 'call');
      } else {
        table.act(cp.userId, 'check');
      }
    }

    expect(table.phase).toBe('showdown');

    const totalEnd =
      table.activeSeats().reduce((s, seat) => s + seat.stack, 0) +
      Object.values(table.potContributions).reduce((a, b) => a + b, 0);

    expect(totalEnd).toBe(totalStart);
  });
});

// ---------------------------------------------------------------------------
// all-in call → showdown
// ---------------------------------------------------------------------------

describe('PokerTable — all-in call → showdown', () => {
  it('all-in situation conserves total chips', () => {
    // alice has 100, bob has 1000
    const table = makeTable();
    table.join('alice', 'Alice', 100);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const totalStart =
      table.activeSeats().reduce((s, seat) => s + seat.stack, 0) +
      Object.values(table.potContributions).reduce((a, b) => a + b, 0);

    let iters = 0;
    while (table.phase !== 'showdown' && iters < 100) {
      iters++;

      const canAct = table.activeSeats().filter((s) => !s.folded && !s.allIn);
      if (canAct.length === 0) {
        // All-in situation — force advance
        table.advancePhase();
        continue;
      }

      const cp = canAct.find((s) => s.seatIndex === table.currentPlayerIndex);
      if (!cp) {
        // currentPlayerIndex might point to an all-in/folded seat; advance manually
        table.advancePhase();
        continue;
      }

      const contrib = table.streetContributions[cp.userId] ?? 0;
      const callAmt = Math.max(0, table.currentBet - contrib);

      if (callAmt > 0 && cp.stack > 0) {
        table.act(cp.userId, 'call');
      } else if (table.currentBet === 0 && cp.stack > 0) {
        // Bet all-in
        const betAmt = cp.stack;
        table.act(cp.userId, 'bet', betAmt);
      } else {
        table.act(cp.userId, 'check');
      }
    }

    expect(table.phase).toBe('showdown');

    const totalEnd =
      table.activeSeats().reduce((s, seat) => s + seat.stack, 0) +
      Object.values(table.potContributions).reduce((a, b) => a + b, 0);

    expect(totalEnd).toBe(totalStart);
    expect(totalStart).toBe(1100);
  });
});

// ---------------------------------------------------------------------------
// illegal acts
// ---------------------------------------------------------------------------

describe('PokerTable — illegal acts', () => {
  it('throws when acting out of turn', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const cp = currentSeat(table);
    const other = table.activeSeats().find((s) => s.userId !== cp.userId)!;

    expect(() => table.act(other.userId, 'check')).toThrow(PokerError);
  });

  it('throws when checking with a bet outstanding', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    // Preflop: big blind is already posted, so UTG must call/raise/fold
    const cp = currentSeat(table);
    expect(() => table.act(cp.userId, 'check')).toThrow(PokerError);
  });
});

// ---------------------------------------------------------------------------
// snapshot
// ---------------------------------------------------------------------------

describe('PokerTable — snapshot', () => {
  it('hides opponent hole cards before showdown', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const snap = table.snapshot('alice');
    const aliceSeat = snap.tableState.seats.find((s) => s?.userId === 'alice');
    const bobSeat = snap.tableState.seats.find((s) => s?.userId === 'bob');

    expect(aliceSeat?.holeCards).toHaveLength(2);
    expect(bobSeat?.holeCards).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// transparent table rake
// ---------------------------------------------------------------------------

function makeRakedTable(rakePercent: number, rakeCap: number): PokerTable {
  tableRakeCounter += 1;
  return new PokerTable({
    id: `rake-table-${tableRakeCounter}`,
    name: 'Raked',
    isPrivate: false,
    maxSeats: 6,
    smallBlind: 5,
    bigBlind: 10,
    rakePercent,
    rakeCap,
    shuffleFn: <T>(arr: T[]) => arr.slice(),
  });
}

let tableRakeCounter = 0;

describe('PokerTable — transparent rake', () => {
  it('retains floor(pot × rakePercent) from an uncontested pot', () => {
    const table = makeRakedTable(0.05, 50);
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const cp = currentSeat(table);
    const pot = Object.values(table.potContributions).reduce((a, b) => a + b, 0);
    const other = table.activeSeats().find((s) => s.userId !== cp.userId)!;
    const otherStackBefore = other.stack;

    table.act(cp.userId, 'fold');

    const rake = Math.min(Math.floor(pot * 0.05), 50);
    expect(table.handRake).toBe(rake);
    expect(table.seatFor(other.userId)!.stack).toBe(otherStackBefore + pot - rake);
  });

  it('splits a contested pot net of rake, conserving stacks minus the rake', () => {
    const table = makeRakedTable(0.05, 50);
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const totalStart =
      table.activeSeats().reduce((s, seat) => s + seat.stack, 0) +
      Object.values(table.potContributions).reduce((a, b) => a + b, 0);

    let iters = 0;
    while (table.phase !== 'showdown' && iters < 100) {
      iters++;
      const cp = currentSeat(table);
      const contrib = table.streetContributions[cp.userId] ?? 0;
      const callAmt = Math.max(0, table.currentBet - contrib);
      if (callAmt > 0 && cp.stack > 0) table.act(cp.userId, 'call');
      else if (table.currentBet === 0) table.act(cp.userId, 'bet', 1000);
      else table.act(cp.userId, 'check');
    }

    const totalEnd = table.activeSeats().reduce((s, seat) => s + seat.stack, 0);
    // The only credits leaving the table economy are the retained rake.
    expect(totalEnd).toBe(totalStart - table.handRake);
    expect(table.handRake).toBeGreaterThan(0);
  });

  it('caps the rake per pot', () => {
    const table = makeRakedTable(0.05, 2);
    table.join('alice', 'Alice', 10_000);
    table.join('bob', 'Bob', 10_000);
    table.startHand();

    // Drive a large pot: current player raises to 1000, other calls.
    let iters = 0;
    while (table.phase !== 'showdown' && iters < 100) {
      iters++;
      const cp = currentSeat(table);
      const contrib = table.streetContributions[cp.userId] ?? 0;
      const callAmt = Math.max(0, table.currentBet - contrib);
      if (callAmt > 0 && cp.stack > 0) table.act(cp.userId, 'call');
      else if (table.currentBet === 0) table.act(cp.userId, 'bet', 1000);
      else table.act(cp.userId, 'check');
    }

    expect(table.phase).toBe('showdown');
    expect(table.handRake).toBe(2); // cap beats the 5% percentage
  });

  it('keeps pots rake-free when the configured rate is zero', () => {
    const table = makeRakedTable(0, 50);
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const cp = currentSeat(table);
    const pot = Object.values(table.potContributions).reduce((a, b) => a + b, 0);
    const other = table.activeSeats().find((s) => s.userId !== cp.userId)!;
    const otherStackBefore = other.stack;

    table.act(cp.userId, 'fold');

    expect(table.handRake).toBe(0);
    expect(table.seatFor(other.userId)!.stack).toBe(otherStackBefore + pot);
  });

  it('exposes the rake configuration in player snapshots', () => {
    const table = makeRakedTable(0.05, 50);
    const snap = table.snapshot('alice');
    expect(snap.tableState.rakePercent).toBe(0.05);
    expect(snap.tableState.rakeCap).toBe(50);
    expect(snap.tableState.handRake).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Regression tests: betting state, blinds, all-in and sit-out edge cases
// ---------------------------------------------------------------------------

describe('PokerTable — per-street betting state', () => {
  it('tracks contributions per street so postflop actions use only current-street chips', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000); // button (seat 0)
    table.join('bob', 'Bob', 1000); // small blind (seat 1)
    table.join('carol', 'Carol', 1000); // big blind (seat 2)
    table.startHand();

    expect(table.dealerButton).toBe(0);
    expect(table.streetContributions).toEqual({ bob: 5, carol: 10 });
    expect(currentSeat(table).userId).toBe('alice');

    table.act('alice', 'call');
    table.act('bob', 'call');
    table.act('carol', 'check');

    expect(table.phase).toBe('flop');
    expect(table.currentBet).toBe(0);
    expect(table.streetContributions).toEqual({});
    expect(table.potContributions).toEqual({ alice: 10, bob: 10, carol: 10 });
    expect(table.currentPlayerIndex).toBe(1); // first seat after dealer

    table.act('bob', 'bet', 20);
    expect(table.streetContributions).toEqual({ bob: 20 });
    expect(table.currentPlayerIndex).toBe(2);

    table.act('carol', 'call');
    // Carol owes the full 20 even though she already had 10 in from preflop.
    expect(table.streetContributions.carol).toBe(20);
    expect(table.potContributions.carol).toBe(30);

    table.act('alice', 'call');
    expect(table.phase).toBe('turn');
    expect(table.streetContributions).toEqual({});
    expect(table.potContributions).toEqual({ alice: 30, bob: 30, carol: 30 });

    table.act('bob', 'bet', 50);
    table.act('carol', 'raise', 150);
    expect(table.currentBet).toBe(150);
    expect(table.streetContributions.carol).toBe(150);
    expect(table.potContributions.carol).toBe(180);
    expect(table.currentPlayerIndex).toBe(0);

    table.act('alice', 'call');
    expect(table.currentPlayerIndex).toBe(1);
    // Bob already put 50 in this street and only owes 100 more.
    table.act('bob', 'call');

    expect(table.phase).toBe('river');
    expect(table.potContributions).toEqual({ alice: 180, bob: 180, carol: 180 });
  });
});

describe('PokerTable — heads-up blinds and button', () => {
  it('makes the heads-up dealer post the small blind and act first preflop', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    expect(table.dealerButton).toBe(0);
    expect(table.streetContributions).toEqual({ alice: 5, bob: 10 });
    expect(currentSeat(table).userId).toBe('alice');

    table.act('alice', 'call');
    table.act('bob', 'check');
    expect(table.phase).toBe('flop');
    // Postflop the big blind (Bob) acts first.
    expect(table.currentPlayerIndex).toBe(1);
  });

  it('moves the button and swaps heads-up blinds on the next hand', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();
    table.act('alice', 'fold'); // dealer/SB folds, Bob wins
    expect(table.phase).toBe('showdown');

    table.startHand();
    expect(table.dealerButton).toBe(1);
    expect(table.streetContributions).toEqual({ bob: 5, alice: 10 });
    expect(currentSeat(table).userId).toBe('bob');
  });
});

describe('PokerTable — all-in and short-stack handling', () => {
  it('runs out the board with no further betting when only one player can act', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 30);
    table.startHand();

    table.act('alice', 'call');
    table.act('bob', 'check');
    expect(table.phase).toBe('flop');

    table.act('bob', 'bet', 20); // Bob is all-in for his last 20
    expect(table.seatFor('bob')!.allIn).toBe(true);
    expect(table.currentPlayerIndex).toBe(0);

    // Alice has nobody who can respond, so she cannot raise.
    expect(() => table.act('alice', 'raise', 100)).toThrow(PokerError);
    table.act('alice', 'call');

    expect(table.phase).toBe('showdown');
    expect(table.community).toHaveLength(5);
    expect(table.activeSeats().reduce((sum, seat) => sum + seat.stack, 0)).toBe(1030);
    expect(table.lastShowdownResult!.pots.reduce((sum, pot) => sum + pot.amount, 0)).toBe(60);
  });

  it('requires the lone funded player to call or fold against all-in blinds', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000); // button / UTG
    table.join('bob', 'Bob', 5); // small blind, all-in for 5
    table.join('carol', 'Carol', 10); // big blind, all-in for 10
    table.startHand();

    expect(table.phase).toBe('preflop');
    expect(table.currentPlayerIndex).toBe(0);
    expect(table.snapshot('alice').tableState.toCall).toBe(10);

    table.act('alice', 'call');
    expect(table.phase).toBe('showdown');
    expect(table.community).toHaveLength(5);
    expect(table.activeSeats().reduce((sum, seat) => sum + seat.stack, 0)).toBe(1015);
  });

  it('runs out immediately when everyone is all-in from the blinds', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 3);
    table.join('bob', 'Bob', 6);
    table.startHand();

    expect(table.phase).toBe('showdown');
    expect(table.community).toHaveLength(5);
    expect(table.lastShowdownResult).toBeDefined();
    expect(table.activeSeats().reduce((sum, seat) => sum + seat.stack, 0)).toBe(9);
  });

  it('allows a short-stack all-in raise for less than a full raise', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000); // button (seat 0)
    table.join('bob', 'Bob', 1000); // small blind (seat 1)
    table.join('carol', 'Carol', 45); // big blind (seat 2)
    table.startHand();

    table.act('alice', 'raise', 30);
    table.act('bob', 'call');
    expect(table.currentPlayerIndex).toBe(2);
    expect(table.minRaise).toBe(20);

    // Carol has 35 behind after posting 10: raising to 45 is all-in for 15 more.
    table.act('carol', 'raise', 45);
    expect(table.currentBet).toBe(45);
    expect(table.seatFor('carol')!.allIn).toBe(true);
    expect(table.seatFor('carol')!.stack).toBe(0);
    expect(table.minRaise).toBe(20); // incomplete raise does not raise the minimum

    table.act('alice', 'call');
    table.act('bob', 'call');
    expect(table.phase).toBe('flop');
    expect(table.potContributions).toEqual({ alice: 45, bob: 45, carol: 45 });
  });

  it('still rejects a non-all-in raise below the minimum raise', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.join('carol', 'Carol', 500);
    table.startHand();

    table.act('alice', 'raise', 30);
    table.act('bob', 'call');
    expect(() => table.act('carol', 'raise', 45)).toThrow(PokerError);
    expect(table.currentBet).toBe(30);
    expect(table.seatFor('carol')!.stack).toBe(490);
  });

  it('returns an uncalled overbet before side pots and rake', () => {
    const table = makeRakedTable(0.05, 50);
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 30);
    table.startHand();

    table.act('alice', 'raise', 100);
    table.act('bob', 'call'); // all-in for 30 total

    expect(table.phase).toBe('showdown');
    expect(table.lastShowdownResult!.pots.reduce((sum, pot) => sum + pot.amount, 0)).toBe(60);
    expect(table.handRake).toBe(3); // 5% of 60 matched chips, not 130
    expect(table.activeSeats().reduce((sum, seat) => sum + seat.stack, 0)).toBe(1030 - 3);
  });
});

describe('PokerTable — zero-stack players and snapshot metadata', () => {
  it('does not deal in seated players with no chips and skips them for blinds', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 100);
    table.join('bob', 'Bob', 1000);
    table.join('carol', 'Carol', 1000);
    table.seatFor('alice')!.stack = 0;
    table.startHand();

    const alice = table.seatFor('alice')!;
    expect(alice.holeCards).toHaveLength(0);
    expect(alice.folded).toBe(true);
    expect(table.seatFor('bob')!.holeCards).toHaveLength(2);
    expect(table.seatFor('carol')!.holeCards).toHaveLength(2);
    expect(table.dealerButton).toBe(1); // Bob is the first funded seat
    expect(table.streetContributions).toEqual({ bob: 5, carol: 10 });
    expect(currentSeat(table).userId).toBe('bob');
  });

  it('requires at least two funded seats to start a hand', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 0);
    table.join('bob', 'Bob', 1000);
    expect(() => table.startHand()).toThrow(PokerError);
  });

  it('exposes viewer identity and persists showdown results across round trips', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    table.startHand();

    const live = table.snapshot('alice').tableState;
    expect(live.viewerUserId).toBe('alice');
    expect(live.viewerSeatIndex).toBe(0);
    expect(live.smallBlind).toBe(5);
    expect(live.bigBlind).toBe(10);
    expect(live.streetContributions).toEqual({ alice: 5, bob: 10 });
    expect(live.toCall).toBe(5);

    table.act('alice', 'fold');
    const done = table.snapshot('alice').tableState;
    expect(done.viewerSeatIndex).toBe(0);
    expect(done.lastShowdownResult?.pots[0]?.winnerIds).toEqual(['bob']);
    // Bob's uncalled 5 is returned before the pot is awarded; 10 stays in the pot.
    expect(done.potTotal).toBe(10);
    expect(done.seats.find((seat) => seat?.userId === 'bob')?.holeCards).toHaveLength(2);

    const persisted = JSON.parse(JSON.stringify(table.toState()));
    const restored = PokerTable.fromState(persisted, { smallBlind: 5, bigBlind: 10 });
    expect(restored.toState()).toEqual(table.toState());
    expect(restored.snapshot('alice')).toEqual(table.snapshot('alice'));
    expect(restored.lastShowdownResult?.pots[0]?.winnerIds).toEqual(['bob']);
  });

  it('rehydrates legacy state without streetContributions or showdown result', () => {
    const table = makeTable();
    table.join('alice', 'Alice', 1000);
    table.join('bob', 'Bob', 1000);
    const legacy = JSON.parse(JSON.stringify(table.toState()));
    delete legacy.streetContributions;
    delete legacy.lastShowdownResult;

    const restored = PokerTable.fromState(legacy, { smallBlind: 5, bigBlind: 10 });
    expect(restored.streetContributions).toEqual({});
    expect(restored.lastShowdownResult).toBeUndefined();
    expect(restored.snapshot('alice').tableState.streetContributions).toEqual({});
  });
});
