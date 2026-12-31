import { fisherYatesShuffleSecure } from '@/lib/rng';
import { evaluate7, compareHands, type PokerCard } from './evaluator';

// ---------------------------------------------------------------------------
// Error
// ---------------------------------------------------------------------------

export class PokerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PokerError';
  }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type Phase = 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type Action = 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface Seat {
  userId: string;
  username: string;
  stack: number;
  seatIndex: number;
  holeCards: PokerCard[];
  folded: boolean;
  allIn: boolean;
}

export interface PokerTableState {
  id: string;
  name: string;
  isPrivate: boolean;
  joinCode?: string;
  maxSeats: number;
  seats: (Seat | null)[];
  deck: PokerCard[];
  community: PokerCard[];
  /** Cumulative chips each player has put into the pot during this hand. */
  potContributions: Record<string, number>;
  /** Chips each player has put in during the current betting street. Optional
   *  for backwards compatibility with persisted states created before it existed. */
  streetContributions?: Record<string, number>;
  /** seatIndex of the current player to act */
  currentPlayerIndex: number;
  phase: Phase;
  currentBet: number;
  minRaise: number;
  dealerButton: number;
  actedSet: string[];
  handNo: number;
  sessionId?: string;
  /** Transparent table rake configuration and the rake taken from the
   *  current hand's pots so far. */
  rakePercent: number;
  rakeCap: number;
  handRake: number;
  /** Result of the most recently completed hand, persisted so the client can
   *  still show winners after a reload. */
  lastShowdownResult?: ShowdownResult;
}

export interface PlayerTableState
  extends Omit<
    PokerTableState,
    'deck' | 'seats' | 'streetContributions' | 'lastShowdownResult'
  > {
  seats: ((Omit<Seat, 'holeCards'> & { holeCards: PokerCard[] | null }) | null)[];
  streetContributions: Record<string, number>;
  lastShowdownResult: ShowdownResult | null;
  viewerUserId: string;
  viewerSeatIndex: number | null;
  smallBlind: number;
  bigBlind: number;
  /** Chips the viewer still owes on the current street (0 when not acting). */
  toCall: number;
  /** Total chips in the pot, including a just-completed hand at showdown. */
  potTotal: number;
}

export interface PlayerSnapshot {
  tableState: PlayerTableState;
}

export type ShuffleFn = <T>(arr: T[]) => T[];

export interface BlindPost {
  userId: string;
  seatIndex: number;
  amount: number;
  stack: number;
  kind: 'small' | 'big';
}

// ---------------------------------------------------------------------------
// Deck building
// ---------------------------------------------------------------------------

const SUITS: PokerCard['suit'][] = ['S', 'H', 'D', 'C'];
const RANKS: PokerCard['rank'][] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

function buildDeck(): PokerCard[] {
  const deck: PokerCard[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

/** Recover per-street contributions for legacy persisted hands. */
function deriveStreetContributions(state: PokerTableState): Record<string, number> {
  if (state.phase === 'waiting' || state.phase === 'showdown') return {};
  if (state.phase === 'preflop') return { ...state.potContributions };
  const result: Record<string, number> = {};
  for (const [userId, amount] of Object.entries(state.potContributions)) {
    if (amount > 0) result[userId] = Math.min(amount, state.currentBet);
  }
  return result;
}

// ---------------------------------------------------------------------------
// PokerTable
// ---------------------------------------------------------------------------

export class PokerTable {
  readonly id: string;
  readonly name: string;
  readonly isPrivate: boolean;
  readonly joinCode?: string;
  readonly maxSeats: number;

  seats: (Seat | null)[];
  deck: PokerCard[];
  community: PokerCard[];
  potContributions: Record<string, number>;
  streetContributions: Record<string, number>;
  /** seatIndex of the player whose turn it is */
  currentPlayerIndex: number;
  phase: Phase;
  currentBet: number;
  minRaise: number;
  dealerButton: number;
  actedSet: string[];
  handNo: number;
  sessionId?: string;
  /** Rake actually retained by the house from the current hand's pots. */
  handRake: number;
  /** Result produced by the action that ended the current hand, if any. */
  lastShowdownResult?: ShowdownResult;

  private smallBlind: number;
  private bigBlind: number;
  private rakePercent: number;
  private rakeCap: number;
  private shuffleFn: ShuffleFn;

  get smallBlindAmount(): number {
    return this.smallBlind;
  }

  get bigBlindAmount(): number {
    return this.bigBlind;
  }

  constructor(opts: {
    id: string;
    name: string;
    isPrivate: boolean;
    joinCode?: string;
    maxSeats: number;
    smallBlind: number;
    bigBlind: number;
    rakePercent?: number;
    rakeCap?: number;
    shuffleFn?: ShuffleFn;
  }) {
    this.id = opts.id;
    this.name = opts.name;
    this.isPrivate = opts.isPrivate;
    this.joinCode = opts.joinCode;
    this.maxSeats = opts.maxSeats;
    this.smallBlind = opts.smallBlind;
    this.bigBlind = opts.bigBlind;
    this.rakePercent = opts.rakePercent ?? 0;
    this.rakeCap = opts.rakeCap ?? 0;
    this.shuffleFn = opts.shuffleFn ?? fisherYatesShuffleSecure;

    this.seats = new Array(opts.maxSeats).fill(null);
    this.deck = [];
    this.community = [];
    this.potContributions = {};
    this.streetContributions = {};
    this.currentPlayerIndex = 0;
    this.phase = 'waiting';
    this.currentBet = 0;
    this.minRaise = opts.bigBlind;
    this.dealerButton = -1;
    this.actedSet = [];
    this.handNo = 0;
    this.handRake = 0;
  }

  /** Rehydrate a table snapshot loaded from the durable PokerTable row. */
  static fromState(
    state: PokerTableState,
    config: { smallBlind: number; bigBlind: number },
  ): PokerTable {
    const table = new PokerTable({
      id: state.id,
      name: state.name,
      isPrivate: state.isPrivate,
      joinCode: state.joinCode,
      maxSeats: state.maxSeats,
      smallBlind: config.smallBlind,
      bigBlind: config.bigBlind,
      rakePercent: state.rakePercent,
      rakeCap: state.rakeCap,
    });

    table.seats = state.seats;
    table.deck = state.deck;
    table.community = state.community;
    table.potContributions = state.potContributions;
    table.streetContributions = state.streetContributions
      ? { ...state.streetContributions }
      : deriveStreetContributions(state);
    table.currentPlayerIndex = state.currentPlayerIndex;
    table.phase = state.phase;
    table.currentBet = state.currentBet;
    table.minRaise = state.minRaise;
    table.dealerButton = state.dealerButton;
    table.actedSet = state.actedSet;
    table.handNo = state.handNo;
    table.sessionId = state.sessionId;
    table.handRake = state.handRake;
    table.lastShowdownResult = state.lastShowdownResult;
    return table;
  }

  // -------------------------------------------------------------------------
  // Seat management
  // -------------------------------------------------------------------------

  join(userId: string, username: string, buyIn: number): number {
    if (this.phase !== 'waiting' && this.phase !== 'showdown') {
      throw new PokerError('Cannot join a hand in progress');
    }
    if (this.seatFor(userId) !== null) {
      throw new PokerError('Already seated at this table');
    }
    const emptyIndex = this.seats.findIndex((s) => s === null);
    if (emptyIndex === -1) {
      throw new PokerError('Table is full');
    }

    this.seats[emptyIndex] = {
      userId,
      username,
      stack: buyIn,
      seatIndex: emptyIndex,
      holeCards: [],
      folded: false,
      allIn: false,
    };

    return emptyIndex;
  }

  leave(userId: string): void {
    const idx = this.seats.findIndex((s) => s?.userId === userId);
    if (idx !== -1) this.seats[idx] = null;
  }

  // -------------------------------------------------------------------------
  // Hand lifecycle
  // -------------------------------------------------------------------------

  startHand(): void {
    const funded = this.fundedSeats();
    if (funded.length < 2) {
      throw new PokerError('Need at least 2 players with chips to start');
    }

    this.handNo++;
    this.phase = 'preflop';
    this.community = [];
    this.potContributions = {};
    this.streetContributions = {};
    this.handRake = 0;
    this.lastShowdownResult = undefined;
    this.actedSet = [];
    this.currentBet = 0;
    this.minRaise = this.bigBlind;

    const fundedIds = new Set(funded.map((seat) => seat.userId));
    // Reset per-player state. Seated players with no chips sit out the hand.
    for (const seat of this.activeSeats()) {
      seat.holeCards = [];
      seat.allIn = false;
      seat.folded = !fundedIds.has(seat.userId);
    }

    // Move dealer button to the next funded seat.
    this.dealerButton = this.nextFundedSeatIndexAfter(this.dealerButton);

    // Build and shuffle deck
    this.deck = this.shuffleFn(buildDeck()) as PokerCard[];

    // Deal 2 hole cards each — starting from seat after dealer
    const dealOrder = this.getDealOrder();
    for (let round = 0; round < 2; round++) {
      for (const seat of dealOrder) {
        seat.holeCards.push(this.deck.pop()!);
      }
    }

    // Post blinds. Heads-up: dealer = small blind, other player = big blind.
    // 3+ players: seat after dealer = small blind, next = big blind.
    const blinds = this.blindPostsForDealer(this.dealerButton);
    for (const blind of blinds) {
      const seat = this.getSeatAtIndex(blind.seatIndex);
      if (!seat) continue;
      this.postBlind(seat, blind.kind === 'small' ? this.smallBlind : this.bigBlind);
    }
    this.currentBet = this.bigBlind;
    this.minRaise = this.bigBlind;

    const canAct = funded.filter((seat) => !seat.allIn);
    if (canAct.length === 0) {
      // Everyone is all-in from the blinds — run the board out immediately.
      this.advancePhase();
      return;
    }

    if (canAct.length === 1) {
      const lone = canAct[0];
      const owed = this.currentBet - (this.streetContributions[lone.userId] ?? 0);
      if (owed <= 0) {
        // Nobody can respond to this player and there is nothing to call.
        this.advancePhase();
        return;
      }
      // The lone player still has to call or fold against the all-in blinds.
      this.currentPlayerIndex = lone.seatIndex;
      return;
    }

    // UTG (preflop first to act) is first funded player after BB who can act.
    // Heads-up that wraps around to the dealer/small blind.
    const bbSeat = blinds.find((blind) => blind.kind === 'big');
    const firstToAct = this.nextCanActSeatIndexAfter(bbSeat?.seatIndex ?? this.dealerButton);
    this.currentPlayerIndex = firstToAct ?? canAct[0].seatIndex;
  }

  private postBlind(seat: Seat, amount: number): void {
    const actual = Math.min(amount, seat.stack);
    seat.stack -= actual;
    if (seat.stack === 0) seat.allIn = true;
    this.potContributions[seat.userId] = (this.potContributions[seat.userId] ?? 0) + actual;
    this.streetContributions[seat.userId] =
      (this.streetContributions[seat.userId] ?? 0) + actual;
  }

  // -------------------------------------------------------------------------
  // Player actions
  // -------------------------------------------------------------------------

  act(userId: string, action: Action, amount = 0): void {
    if (this.phase === 'waiting' || this.phase === 'showdown') {
      throw new PokerError('No betting in this phase');
    }

    const seat = this.seatFor(userId);
    if (!seat) throw new PokerError('Not seated at this table');
    if (seat.folded) throw new PokerError('Already folded');
    if (seat.allIn) throw new PokerError('Already all-in');

    if (this.currentPlayerIndex !== seat.seatIndex) {
      throw new PokerError('Not your turn');
    }

    const contributed = this.potContributions[userId] ?? 0;
    const street = this.streetContributions[userId] ?? 0;
    const callAmount = Math.max(0, this.currentBet - street);

    switch (action) {
      case 'fold':
        seat.folded = true;
        break;

      case 'check':
        if (callAmount > 0) throw new PokerError('Cannot check — there is a bet to call');
        break;

      case 'call': {
        const toCall = Math.min(callAmount, seat.stack);
        seat.stack -= toCall;
        if (seat.stack === 0) seat.allIn = true;
        this.potContributions[userId] = contributed + toCall;
        this.streetContributions[userId] = street + toCall;
        break;
      }

      case 'bet': {
        if (this.currentBet > 0) throw new PokerError('Cannot bet — use raise');
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new PokerError('Bet amount must be positive');
        }
        if (amount < this.bigBlind && amount < seat.stack) {
          throw new PokerError(`Bet must be at least ${this.bigBlind}`);
        }
        if (!this.hasRespondingOpponent(userId)) {
          throw new PokerError('No opponent can respond to a bet');
        }
        const toAdd = Math.min(amount, seat.stack);
        seat.stack -= toAdd;
        if (seat.stack === 0) seat.allIn = true;
        this.potContributions[userId] = contributed + toAdd;
        this.streetContributions[userId] = street + toAdd;
        this.currentBet = this.streetContributions[userId];
        this.minRaise = Math.max(this.bigBlind, toAdd);
        this.actedSet = [];
        break;
      }

      case 'raise': {
        if (this.currentBet <= 0) {
          throw new PokerError('Cannot raise — there is no bet to raise; use bet');
        }
        if (!this.hasRespondingOpponent(userId)) {
          throw new PokerError('No opponent can respond to a raise');
        }
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new PokerError('Raise amount must be positive');
        }
        // `amount` is the total raise-to amount for this street.
        const requestedRaiseTo = Math.floor(amount);
        if (requestedRaiseTo <= this.currentBet) {
          throw new PokerError(`Raise must be greater than the current bet of ${this.currentBet}`);
        }
        const maxRaiseTo = street + seat.stack;
        if (maxRaiseTo <= this.currentBet) {
          throw new PokerError('Not enough chips to raise — call or fold instead');
        }
        const raiseTo = Math.min(requestedRaiseTo, maxRaiseTo);
        const increment = raiseTo - this.currentBet;
        const isAllIn = raiseTo === maxRaiseTo;
        if (increment < this.minRaise && !isAllIn) {
          throw new PokerError(`Raise must be at least ${this.minRaise} more than current bet`);
        }
        const toPut = raiseTo - street;
        seat.stack -= toPut;
        if (seat.stack === 0) seat.allIn = true;
        this.potContributions[userId] = contributed + toPut;
        this.streetContributions[userId] = street + toPut;
        if (increment >= this.minRaise) this.minRaise = increment;
        this.currentBet = raiseTo;
        this.actedSet = [];
        break;
      }
    }

    this.actedSet.push(userId);

    // Check if only one player remains (everyone else folded)
    const remaining = this.handSeats().filter((s) => !s.folded);
    if (remaining.length === 1) {
      this.awardUncontested(remaining[0]);
      return;
    }

    // Check if betting round is over
    if (this.isBettingRoundOver()) {
      this.advancePhase();
    } else {
      this.moveToNextPlayer();
    }
  }

  /** Fold a disconnected player's hand without requiring it to be their turn. */
  forceFold(userId: string): void {
    if (this.phase === 'waiting' || this.phase === 'showdown') return;
    const seat = this.seatFor(userId);
    if (!seat || seat.folded) return;

    const wasCurrentPlayer = this.currentPlayerIndex === seat.seatIndex;
    seat.folded = true;
    if (!this.actedSet.includes(userId)) this.actedSet.push(userId);

    const remaining = this.handSeats().filter((activeSeat) => !activeSeat.folded);
    if (remaining.length === 1) {
      this.awardUncontested(remaining[0]);
    } else if (wasCurrentPlayer) {
      if (this.isBettingRoundOver()) this.advancePhase();
      else this.moveToNextPlayer();
    }
  }

  private hasRespondingOpponent(userId: string): boolean {
    return this.handSeats().some(
      (seat) => seat.userId !== userId && !seat.folded && !seat.allIn,
    );
  }

  private returnUncalledContribution(): number {
    const contributors = Object.entries(this.potContributions).filter(([, amount]) => amount > 0);
    if (contributors.length === 0) return 0;

    contributors.sort((a, b) => b[1] - a[1]);
    const [topId, topAmount] = contributors[0];
    const secondAmount = contributors.length > 1 ? contributors[1][1] : 0;
    const excess = topAmount - secondAmount;
    if (excess <= 0) return 0;

    const topSeat = this.seatFor(topId);
    // A folded player's overbet is forfeited to the pot rather than returned.
    if (!topSeat || topSeat.folded) return 0;

    topSeat.stack += excess;
    const remaining = topAmount - excess;
    if (remaining > 0) this.potContributions[topId] = remaining;
    else delete this.potContributions[topId];
    return excess;
  }

  private awardUncontested(winner: Seat): ShowdownResult {
    this.returnUncalledContribution();
    const pot = Object.values(this.potContributions).reduce((sum, amount) => sum + amount, 0);
    const rake = this.takeRake(pot);
    winner.stack += pot - rake;
    const result: ShowdownResult = {
      pots: [{ amount: pot, rake, winnerIds: [winner.userId], contribution: pot }],
      handRanks: {},
    };
    this.lastShowdownResult = result;
    this.potContributions = {};
    this.streetContributions = {};
    this.actedSet = [];
    this.phase = 'showdown';
    return result;
  }

  private isBettingRoundOver(): boolean {
    const canAct = this.handSeats().filter((s) => !s.folded && !s.allIn);
    // If nobody can act, round is over
    if (canAct.length === 0) return true;

    // Every active (non-folded, non-allIn) player must have:
    //  1. acted at least once this street
    //  2. contributed the current street's bet
    for (const seat of canAct) {
      const contributed = this.streetContributions[seat.userId] ?? 0;
      if (contributed < this.currentBet) return false;
      if (!this.actedSet.includes(seat.userId)) return false;
    }
    return true;
  }

  private moveToNextPlayer(): void {
    const canAct = this.handSeats()
      .filter((s) => !s.folded && !s.allIn)
      .map((s) => s.seatIndex);

    if (canAct.length === 0) return;

    // Find next seat index > currentPlayerIndex (wrapping around)
    const sorted = canAct.slice().sort((a, b) => a - b);
    const next = sorted.find((idx) => idx > this.currentPlayerIndex);
    this.currentPlayerIndex = next !== undefined ? next : sorted[0];
  }

  // -------------------------------------------------------------------------
  // Phase advancement
  // -------------------------------------------------------------------------

  advancePhase(): void {
    switch (this.phase) {
      case 'preflop':
        this.community.push(this.deck.pop()!, this.deck.pop()!, this.deck.pop()!);
        this.phase = 'flop';
        break;
      case 'flop':
        this.community.push(this.deck.pop()!);
        this.phase = 'turn';
        break;
      case 'turn':
        this.community.push(this.deck.pop()!);
        this.phase = 'river';
        break;
      case 'river':
        this.showdown();
        return;
      default:
        return;
    }

    // Reset betting for new street
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    this.actedSet = [];
    this.streetContributions = {};

    const remaining = this.handSeats().filter((s) => !s.folded);
    if (remaining.length === 0) {
      this.showdown();
      return;
    }
    if (remaining.length === 1) {
      this.awardUncontested(remaining[0]);
      return;
    }

    // If at most one player can still put chips in, nobody can respond to a
    // bet — run the remaining board out with no further betting.
    const canAct = remaining.filter((s) => !s.allIn);
    if (canAct.length <= 1) {
      this.advancePhase();
      return;
    }

    // First to act post-flop: first active non-folded seat after dealer
    const firstToAct = this.nextCanActSeatIndexAfter(this.dealerButton);
    if (firstToAct !== null) this.currentPlayerIndex = firstToAct;
  }

  // -------------------------------------------------------------------------
  // Showdown
  // -------------------------------------------------------------------------

  showdown(): ShowdownResult {
    this.phase = 'showdown';

    const stillIn = this.handSeats().filter((s) => !s.folded);

    if (stillIn.length === 0) {
      const result: ShowdownResult = { pots: [], handRanks: {} };
      this.lastShowdownResult = result;
      this.potContributions = {};
      this.streetContributions = {};
      this.actedSet = [];
      return result;
    }

    if (stillIn.length === 1) {
      return this.awardUncontested(stillIn[0]);
    }

    // Return any uncalled portion of the largest bet before building side pots
    // so it is neither raked nor treated as a pot only its owner can win.
    this.returnUncalledContribution();

    // Compute side pots
    const pots = computeSidePots(this.potContributions, stillIn.map((s) => s.userId));

    // Evaluate hands
    const handRanks: Record<string, import('./evaluator').HandRank> = {};
    for (const seat of stillIn) {
      handRanks[seat.userId] = evaluate7([...seat.holeCards, ...this.community]);
    }

    // Award each pot
    const awardedPots: { amount: number; rake: number; winnerIds: string[]; contribution: number }[] = [];

    for (const pot of pots) {
      const eligible = pot.eligiblePlayers;
      if (eligible.length === 0) continue;
      const potWinners: string[] = [];
      let best = handRanks[eligible[0]];

      for (const pid of eligible.slice(1)) {
        const r = handRanks[pid];
        if (r && compareHands(r, best) > 0) best = r;
      }

      for (const pid of eligible) {
        const r = handRanks[pid];
        if (r && compareHands(r, best) === 0) potWinners.push(pid);
      }
      if (potWinners.length === 0) continue;

      const rake = this.takeRake(pot.amount);
      const net = pot.amount - rake;
      const share = Math.floor(net / potWinners.length);
      const remainder = net - share * potWinners.length;

      for (let i = 0; i < potWinners.length; i++) {
        const seat = this.seatFor(potWinners[i]);
        if (seat) seat.stack += share + (i === 0 ? remainder : 0);
      }

      awardedPots.push({ amount: pot.amount, rake, winnerIds: potWinners, contribution: pot.cap });
    }

    this.potContributions = {};
    this.streetContributions = {};
    this.actedSet = [];

    const result = { pots: awardedPots, handRanks };
    this.lastShowdownResult = result;
    return result;
  }

  // -------------------------------------------------------------------------
  // Rake
  // -------------------------------------------------------------------------

  /**
   * Whole-credit rake retained by the house from a pot:
   * min(floor(pot × rakePercent), rakeCap). The rake is accumulated on
   * `handRake` so settlement can record it exactly once per hand.
   */
  private takeRake(pot: number): number {
    if (pot <= 0 || this.rakePercent <= 0) return 0;
    const rake = Math.min(Math.floor(pot * this.rakePercent), this.rakeCap);
    this.handRake += rake;
    return rake;
  }

  // -------------------------------------------------------------------------
  // Snapshots
  // -------------------------------------------------------------------------

  snapshot(viewerUserId: string): PlayerSnapshot {
    const isShowdown = this.phase === 'showdown';
    const seats = this.seats.map((seat) => {
      if (!seat) return null;
      const isViewer = seat.userId === viewerUserId;
      return {
        userId: seat.userId,
        username: seat.username,
        stack: seat.stack,
        seatIndex: seat.seatIndex,
        folded: seat.folded,
        allIn: seat.allIn,
        holeCards: isViewer || (isShowdown && !seat.folded) ? seat.holeCards : null,
      };
    });

    const viewer = this.seatFor(viewerUserId);
    const streetContributions = { ...this.streetContributions };
    const activePhase =
      this.phase !== 'waiting' && this.phase !== 'showdown';
    const toCall = activePhase && viewer
      ? Math.max(0, this.currentBet - (streetContributions[viewerUserId] ?? 0))
      : 0;
    const currentPot = Object.values(this.potContributions).reduce((sum, amount) => sum + amount, 0);
    const showdownPot = this.lastShowdownResult
      ? this.lastShowdownResult.pots.reduce((sum, pot) => sum + pot.amount, 0)
      : 0;
    const potTotal = isShowdown && currentPot === 0 && showdownPot > 0 ? showdownPot : currentPot;

    return {
      tableState: {
        id: this.id,
        name: this.name,
        isPrivate: this.isPrivate,
        joinCode: undefined, // never expose join code to clients; only needed server-side
        maxSeats: this.maxSeats,
        seats,
        community: this.community,
        potContributions: { ...this.potContributions },
        streetContributions,
        currentPlayerIndex: this.currentPlayerIndex,
        phase: this.phase,
        currentBet: this.currentBet,
        minRaise: this.minRaise,
        dealerButton: this.dealerButton,
        actedSet: [...this.actedSet],
        handNo: this.handNo,
        sessionId: this.sessionId,
        rakePercent: this.rakePercent,
        rakeCap: this.rakeCap,
        handRake: this.handRake,
        lastShowdownResult: this.lastShowdownResult ?? null,
        viewerUserId,
        viewerSeatIndex: viewer?.seatIndex ?? null,
        smallBlind: this.smallBlind,
        bigBlind: this.bigBlind,
        toCall,
        potTotal,
      },
    };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /** All seated players, including broke players sitting out. */
  activeSeats(): Seat[] {
    return this.seats.filter((s): s is Seat => s !== null);
  }

  /** Seated players with chips available to be dealt into the next hand. */
  fundedSeats(): Seat[] {
    return this.seats.filter((s): s is Seat => s !== null && s.stack > 0);
  }

  seatFor(userId: string): Seat | null {
    return this.seats.find((s) => s?.userId === userId) ?? null;
  }

  private getSeatAtIndex(seatIndex: number): Seat | null {
    return this.seats[seatIndex] ?? null;
  }

  /** Players who were actually dealt cards in the current hand. */
  private handSeats(): Seat[] {
    return this.activeSeats().filter((seat) => seat.holeCards.length > 0);
  }

  private nextFundedSeatIndexAfter(fromSeatIndex: number): number {
    const players = this.fundedSeats().sort((a, b) => a.seatIndex - b.seatIndex);
    if (players.length === 0) return 0;
    const indices = players.map((s) => s.seatIndex);
    const next = indices.find((idx) => idx > fromSeatIndex);
    return next !== undefined ? next : indices[0];
  }

  private nextCanActSeatIndexAfter(fromSeatIndex: number): number | null {
    const players = this.handSeats()
      .filter((s) => !s.folded && !s.allIn)
      .sort((a, b) => a.seatIndex - b.seatIndex);
    if (players.length === 0) return null;
    const indices = players.map((s) => s.seatIndex);
    const next = indices.find((idx) => idx > fromSeatIndex);
    return next !== undefined ? next : indices[0];
  }

  /**
   * Blinds that will be posted when the next hand starts. Used by callers to
   * run risk gates before `startHand()` mutates any stacks.
   */
  previewNextBlinds(): BlindPost[] {
    const funded = this.fundedSeats();
    if (funded.length < 2) return [];
    const nextDealer = this.nextFundedSeatIndexAfter(this.dealerButton);
    return this.blindPostsForDealer(nextDealer);
  }

  private blindPostsForDealer(dealerIndex: number): BlindPost[] {
    const funded = this.fundedSeats().sort((a, b) => a.seatIndex - b.seatIndex);
    if (funded.length < 2) return [];
    const indices = funded.map((seat) => seat.seatIndex);
    const nextAfter = (from: number) => indices.find((index) => index > from) ?? indices[0];

    let smallIndex: number;
    let bigIndex: number;
    if (funded.length === 2) {
      // Heads-up: the dealer posts the small blind, the other player the big blind.
      smallIndex = dealerIndex;
      bigIndex = nextAfter(dealerIndex);
    } else {
      smallIndex = nextAfter(dealerIndex);
      bigIndex = nextAfter(smallIndex);
    }

    const smallSeat = funded.find((seat) => seat.seatIndex === smallIndex);
    const bigSeat = funded.find((seat) => seat.seatIndex === bigIndex);
    const posts: BlindPost[] = [];
    if (smallSeat) {
      posts.push({
        userId: smallSeat.userId,
        seatIndex: smallSeat.seatIndex,
        amount: Math.min(this.smallBlind, smallSeat.stack),
        stack: smallSeat.stack,
        kind: 'small',
      });
    }
    if (bigSeat) {
      posts.push({
        userId: bigSeat.userId,
        seatIndex: bigSeat.seatIndex,
        amount: Math.min(this.bigBlind, bigSeat.stack),
        stack: bigSeat.stack,
        kind: 'big',
      });
    }
    return posts;
  }

  private getDealOrder(): Seat[] {
    // Start dealing from seat after dealer button, in seatIndex order
    const players = this.fundedSeats().sort((a, b) => a.seatIndex - b.seatIndex);
    const dbIdx = players.findIndex((s) => s.seatIndex === this.dealerButton);
    if (dbIdx === -1) return players;
    return [...players.slice(dbIdx + 1), ...players.slice(0, dbIdx + 1)];
  }

  toState(): PokerTableState {
    const state: PokerTableState = {
      id: this.id,
      name: this.name,
      isPrivate: this.isPrivate,
      joinCode: this.joinCode,
      maxSeats: this.maxSeats,
      seats: this.seats,
      deck: this.deck,
      community: this.community,
      potContributions: this.potContributions,
      streetContributions: this.streetContributions,
      currentPlayerIndex: this.currentPlayerIndex,
      phase: this.phase,
      currentBet: this.currentBet,
      minRaise: this.minRaise,
      dealerButton: this.dealerButton,
      actedSet: this.actedSet,
      handNo: this.handNo,
      sessionId: this.sessionId,
      rakePercent: this.rakePercent,
      rakeCap: this.rakeCap,
      handRake: this.handRake,
    };
    if (this.lastShowdownResult) state.lastShowdownResult = this.lastShowdownResult;
    return state;
  }
}

// ---------------------------------------------------------------------------
// Side pot computation
// ---------------------------------------------------------------------------

interface SidePot {
  amount: number;
  cap: number;
  eligiblePlayers: string[];
}

function computeSidePots(
  contributions: Record<string, number>,
  activePlayers: string[],
): SidePot[] {
  const positive = Object.values(contributions).filter((amount) => amount > 0);
  if (positive.length === 0) return [];
  const uniqueCaps = Array.from(new Set(positive)).sort((a, b) => a - b);
  const pots: SidePot[] = [];
  let prev = 0;

  for (const cap of uniqueCaps) {
    const level = cap - prev;
    if (level <= 0) continue;

    let amount = 0;
    for (const contrib of Object.values(contributions)) {
      amount += Math.min(Math.max(contrib - prev, 0), level);
    }

    let eligible = activePlayers.filter((pid) => (contributions[pid] ?? 0) >= cap);
    // Dead money above every remaining player's contribution (e.g. a
    // disconnected player's forfeited overbet) is contested by all remaining
    // players rather than vanishing.
    if (eligible.length === 0 && activePlayers.length > 0) eligible = activePlayers;

    if (amount > 0) pots.push({ amount, cap, eligiblePlayers: eligible });
    prev = cap;
  }

  return pots;
}

// ---------------------------------------------------------------------------
// Showdown result type
// ---------------------------------------------------------------------------

export interface ShowdownResult {
  pots: { amount: number; rake: number; winnerIds: string[]; contribution: number }[];
  handRanks: Record<string, import('./evaluator').HandRank>;
}
