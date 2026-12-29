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
      const contrib = table.potContributions[cp.userId] ?? 0;
      const callAmt = table.currentBet - contrib;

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

      const contrib = table.potContributions[cp.userId] ?? 0;
      const callAmt = table.currentBet - contrib;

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
