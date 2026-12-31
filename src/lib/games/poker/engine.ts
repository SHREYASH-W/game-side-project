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
  potContributions: Record<string, number>;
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
}

export interface PlayerSnapshot {
  tableState: Omit<PokerTableState, 'deck' | 'seats'> & {
    seats: ((Omit<Seat, 'holeCards'> & { holeCards: PokerCard[] | null }) | null)[];
  };
}

export type ShuffleFn = <T>(arr: T[]) => T[];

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
    table.currentPlayerIndex = state.currentPlayerIndex;
    table.phase = state.phase;
    table.currentBet = state.currentBet;
    table.minRaise = state.minRaise;
    table.dealerButton = state.dealerButton;
    table.actedSet = state.actedSet;
    table.handNo = state.handNo;
    table.sessionId = state.sessionId;
    table.handRake = state.handRake;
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
    const activePlayers = this.activeSeats();
    if (activePlayers.length < 2) {
      throw new PokerError('Need at least 2 players to start');
    }

    this.handNo++;
    this.phase = 'preflop';
    this.community = [];
    this.potContributions = {};
    this.handRake = 0;
    this.lastShowdownResult = undefined;
    this.actedSet = [];
    this.currentBet = 0;
    this.minRaise = this.bigBlind;

    // Reset per-player state
    for (const seat of activePlayers) {
      seat.holeCards = [];
      seat.folded = false;
      seat.allIn = false;
    }

    // Move dealer button to next active seat
    this.dealerButton = this.nextActiveSeatIndexAfter(this.dealerButton);

    // Build and shuffle deck
    this.deck = this.shuffleFn(buildDeck()) as PokerCard[];

    // Deal 2 hole cards each — starting from seat after dealer
    const dealOrder = this.getDealOrder();
    for (let round = 0; round < 2; round++) {
      for (const seat of dealOrder) {
        seat.holeCards.push(this.deck.pop()!);
      }
    }

    // Post blinds
    // In 2-player (HU): dealer = SB, other = BB
    // In 3+ players: seat after dealer = SB, next = BB
    const sbSeat = this.getSeatAtIndex(this.nextActiveSeatIndexAfter(this.dealerButton));
    const bbSeat = this.getSeatAtIndex(this.nextActiveSeatIndexAfter(sbSeat?.seatIndex ?? this.dealerButton));

    if (sbSeat) this.postBlind(sbSeat, this.smallBlind);
    if (bbSeat) this.postBlind(bbSeat, this.bigBlind);
    this.currentBet = this.bigBlind;
    this.minRaise = this.bigBlind;

    // UTG (preflop first to act) is after BB
    const utgSeatIndex = this.nextActiveSeatIndexAfter(bbSeat?.seatIndex ?? (sbSeat?.seatIndex ?? this.dealerButton));
    this.currentPlayerIndex = utgSeatIndex;
  }

  private postBlind(seat: Seat, amount: number): void {
    const actual = Math.min(amount, seat.stack);
    seat.stack -= actual;
    if (seat.stack === 0) seat.allIn = true;
    this.potContributions[seat.userId] = (this.potContributions[seat.userId] ?? 0) + actual;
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
    const callAmount = this.currentBet - contributed;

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
        break;
      }

      case 'bet': {
        if (this.currentBet > 0) throw new PokerError('Cannot bet — use raise');
        if (amount < this.bigBlind) throw new PokerError(`Bet must be at least ${this.bigBlind}`);
        const toAdd = Math.min(amount, seat.stack);
        seat.stack -= toAdd;
        if (seat.stack === 0) seat.allIn = true;
        this.potContributions[userId] = contributed + toAdd;
        this.minRaise = toAdd;
        this.currentBet = this.potContributions[userId];
        this.actedSet = [];
        break;
      }

      case 'raise': {
        const totalRaise = amount;
        if (totalRaise - this.currentBet < this.minRaise) {
          throw new PokerError(`Raise must be at least ${this.minRaise} more than current bet`);
        }
        const toPut = Math.min(totalRaise - contributed, seat.stack);
        seat.stack -= toPut;
        if (seat.stack === 0) seat.allIn = true;
        this.potContributions[userId] = contributed + toPut;
        this.minRaise = Math.max(this.minRaise, this.potContributions[userId] - this.currentBet);
        this.currentBet = Math.max(this.currentBet, this.potContributions[userId]);
        this.actedSet = [];
        break;
      }
    }

    this.actedSet.push(userId);

    // Check if only one player remains (everyone else folded)
    const remaining = this.activeSeats().filter((s) => !s.folded);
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

    const remaining = this.activeSeats().filter((activeSeat) => !activeSeat.folded);
    if (remaining.length === 1) {
      this.awardUncontested(remaining[0]);
    } else if (wasCurrentPlayer) {
      if (this.isBettingRoundOver()) this.advancePhase();
      else this.moveToNextPlayer();
    }
  }

  private awardUncontested(winner: Seat): void {
    const pot = Object.values(this.potContributions).reduce((sum, amount) => sum + amount, 0);
    const rake = this.takeRake(pot);
    winner.stack += pot - rake;
    this.lastShowdownResult = {
      pots: [{ amount: pot, rake, winnerIds: [winner.userId], contribution: pot }],
      handRanks: {},
    };
    this.potContributions = {};
    this.phase = 'showdown';
  }

  private isBettingRoundOver(): boolean {
    const canAct = this.activeSeats().filter((s) => !s.folded && !s.allIn);
    // If nobody can act, round is over
    if (canAct.length === 0) return true;

    // Every active (non-folded, non-allIn) player must have:
    //  1. acted at least once this street
    //  2. contributed the current bet
    for (const seat of canAct) {
      const contributed = this.potContributions[seat.userId] ?? 0;
      if (contributed < this.currentBet) return false;
      if (!this.actedSet.includes(seat.userId)) return false;
    }
    return true;
  }

  private moveToNextPlayer(): void {
    const canAct = this.activeSeats()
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
        this.phase = 'showdown';
        this.showdown();
        return;
      default:
        return;
    }

    // Reset betting for new street
    this.currentBet = 0;
    this.minRaise = this.bigBlind;
    this.actedSet = [];

    // If everyone remaining is all-in, skip to next phase immediately
    const canAct = this.activeSeats().filter((s) => !s.folded && !s.allIn);
    if (canAct.length === 0) {
      this.advancePhase();
      return;
    }

    // First to act post-flop: first active non-folded seat after dealer
    const firstToAct = this.nextActiveSeatIndexAfter(this.dealerButton, { skipFolded: true });
    this.currentPlayerIndex = firstToAct;
  }

  // -------------------------------------------------------------------------
  // Showdown
  // -------------------------------------------------------------------------

  showdown(): ShowdownResult {
    this.phase = 'showdown';

    const stillIn = this.activeSeats().filter((s) => !s.folded);

    if (stillIn.length === 1) {
      const pot = Object.values(this.potContributions).reduce((a, b) => a + b, 0);
      const rake = this.takeRake(pot);
      stillIn[0].stack += pot - rake;
      const result: ShowdownResult = {
        pots: [{ amount: pot, rake, winnerIds: [stillIn[0].userId], contribution: pot }],
        handRanks: {},
      };
      this.potContributions = {};
      this.lastShowdownResult = result;
      return result;
    }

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
    const seats = this.seats.map((seat) => {
      if (!seat) return null;
      const isShowdown = this.phase === 'showdown';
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

    return {
      tableState: {
        id: this.id,
        name: this.name,
        isPrivate: this.isPrivate,
        joinCode: undefined, // never expose join code to clients; only needed server-side
        maxSeats: this.maxSeats,
        seats,
        community: this.community,
        potContributions: this.potContributions,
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
      },
    };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  activeSeats(): Seat[] {
    return this.seats.filter((s): s is Seat => s !== null);
  }

  seatFor(userId: string): Seat | null {
    return this.seats.find((s) => s?.userId === userId) ?? null;
  }

  private getSeatAtIndex(seatIndex: number): Seat | null {
    return this.seats[seatIndex] ?? null;
  }

  /**
   * Returns the seatIndex of the next active (non-null, optionally non-folded)
   * seat after `fromSeatIndex`, wrapping around.
   */
  private nextActiveSeatIndexAfter(fromSeatIndex: number, opts?: { skipFolded?: boolean }): number {
    const players = this.activeSeats().filter((s) => opts?.skipFolded ? !s.folded : true);
    if (players.length === 0) return 0;

    const indices = players.map((s) => s.seatIndex).sort((a, b) => a - b);
    const next = indices.find((idx) => idx > fromSeatIndex);
    return next !== undefined ? next : indices[0];
  }

  private getDealOrder(): Seat[] {
    // Start dealing from seat after dealer button, in seatIndex order
    const players = this.activeSeats().sort((a, b) => a.seatIndex - b.seatIndex);
    const dbIdx = players.findIndex((s) => s.seatIndex === this.dealerButton);
    if (dbIdx === -1) return players;
    return [...players.slice(dbIdx + 1), ...players.slice(0, dbIdx + 1)];
  }

  toState(): PokerTableState {
    return {
      id: this.id,
      name: this.name,
      isPrivate: this.isPrivate,
      joinCode: this.joinCode,
      maxSeats: this.maxSeats,
      seats: this.seats,
      deck: this.deck,
      community: this.community,
      potContributions: this.potContributions,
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
  const uniqueCaps = Array.from(new Set(Object.values(contributions))).sort((a, b) => a - b);
  const pots: SidePot[] = [];
  let prev = 0;

  for (const cap of uniqueCaps) {
    const level = cap - prev;
    if (level <= 0) continue;

    let amount = 0;
    for (const contrib of Object.values(contributions)) {
      amount += Math.min(Math.max(contrib - prev, 0), level);
    }

    const eligible = activePlayers.filter((pid) => (contributions[pid] ?? 0) >= cap);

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
