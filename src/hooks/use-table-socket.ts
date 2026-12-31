'use client';

import { useState, useEffect, useCallback, useRef } from 'react';

export interface PokerCard {
  rank: number;
  suit: string;
}

export interface PokerSeat {
  userId: string;
  username: string;
  stack: number;
  seatIndex: number;
  folded: boolean;
  allIn: boolean;
  holeCards: PokerCard[] | null;
}

export interface HandRank {
  category: number;
  kickers: number[];
}

export interface ShowdownPot {
  amount: number;
  rake: number;
  winnerIds: string[];
  contribution: number;
}

export interface ShowdownResult {
  pots: ShowdownPot[];
  handRanks: Record<string, HandRank>;
}

export interface PokerTableState {
  id: string;
  name: string;
  isPrivate?: boolean;
  maxSeats: number;
  seats: (PokerSeat | null)[];
  community: PokerCard[];
  potContributions: Record<string, number>;
  streetContributions?: Record<string, number>;
  currentPlayerIndex: number;
  phase: 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  currentBet: number;
  minRaise: number;
  dealerButton: number;
  actedSet: string[];
  handNo: number;
  sessionId?: string;
  rakePercent?: number;
  rakeCap?: number;
  handRake?: number;
  lastShowdownResult?: ShowdownResult | null;
  viewerUserId?: string;
  viewerSeatIndex?: number | null;
  smallBlind?: number;
  bigBlind?: number;
  toCall?: number;
  potTotal?: number;
}

export interface ChatMessage {
  userId: string;
  username: string;
  message: string;
  at: string;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type PokerAction = 'fold' | 'check' | 'call' | 'bet' | 'raise';
export type PendingAction = 'action' | 'chat' | 'next-hand' | 'leave' | 'delete';

type Snapshot = {
  tableState: PokerTableState;
  chat?: ChatMessage[];
  canDelete?: boolean;
};

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function errorMessage(data: unknown, fallback: string): string {
  if (data && typeof data === 'object') {
    const record = data as { message?: unknown; error?: unknown };
    if (typeof record.message === 'string' && record.message.trim()) return record.message;
    if (typeof record.error === 'string' && record.error.trim()) return record.error;
  }
  return fallback;
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/**
 * Amplify Gen 3 hosting does not run a custom Socket.IO listener. Poker table
 * state is durable in Amplify Postgres, so this hook joins over HTTP and polls
 * for updates instead of opening a WebSocket.
 *
 * Snapshots are sequenced so an older in-flight poll can never overwrite a
 * fresher action response; transient poll failures keep the current table on
 * screen and surface a recoverable error instead of blanking the page.
 */
export function useTableSocket(
  tableId: string,
  options: {
    buyIn: number;
    joinCode?: string;
  },
) {
  const { buyIn, joinCode } = options;

  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [tableState, setTableState] = useState<PokerTableState | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [canDelete, setCanDelete] = useState(false);
  const [socketError, setSocketError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [attempt, setAttempt] = useState(0);

  const stoppedRef = useRef(false);
  const runIdRef = useRef(0);
  const requestSeqRef = useRef(0);
  const lastAppliedSeqRef = useRef(-1);
  const hasTableRef = useRef(false);
  const pendingRef = useRef<PendingAction | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applySnapshot = useCallback((snapshot: Snapshot, seq: number) => {
    if (stoppedRef.current) return;
    if (seq <= lastAppliedSeqRef.current) return;
    lastAppliedSeqRef.current = seq;
    if (snapshot?.tableState) {
      hasTableRef.current = true;
      setTableState(snapshot.tableState);
    }
    setChat(Array.isArray(snapshot?.chat) ? snapshot.chat : []);
    setCanDelete(Boolean(snapshot?.canDelete));
  }, []);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    stoppedRef.current = false;
    const runId = ++runIdRef.current;
    let cancelled = false;
    const controller = new AbortController();

    const isActive = () =>
      !cancelled && !stoppedRef.current && runIdRef.current === runId && !controller.signal.aborted;

    const clearTimer = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const schedulePoll = () => {
      clearTimer();
      if (!isActive()) return;
      timerRef.current = setTimeout(() => {
        void poll();
      }, 1000);
    };

    const poll = async () => {
      if (!isActive()) return;
      const seq = ++requestSeqRef.current;
      try {
        const response = await fetch(
          `/api/games/poker/tables/${encodeURIComponent(tableId)}`,
          { cache: 'no-store', signal: controller.signal },
        );
        const data = await readJson(response);
        if (!response.ok) {
          throw new Error(errorMessage(data, 'Could not refresh poker table.'));
        }
        if (!isActive()) return;
        applySnapshot(data as Snapshot, seq);
        setStatus('connected');
        setSocketError((prev) => (hasTableRef.current ? null : prev));
      } catch (error) {
        if (!isActive()) return;
        const message = errorText(error, 'Could not refresh poker table.');
        setSocketError(message);
        // Keep showing the last good table on transient poll failures.
        setStatus(hasTableRef.current ? 'connected' : 'error');
      } finally {
        schedulePoll();
      }
    };

    const joinAndPoll = async () => {
      setSocketError(null);
      if (!hasTableRef.current) setStatus('connecting');
      const seq = ++requestSeqRef.current;
      try {
        const response = await fetch(
          `/api/games/poker/tables/${encodeURIComponent(tableId)}/join`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ buyIn, joinCode }),
            signal: controller.signal,
          },
        );
        const data = await readJson(response);
        if (!response.ok) {
          throw new Error(errorMessage(data, 'Could not join poker table.'));
        }
        if (!isActive()) return;
        applySnapshot(data as Snapshot, seq);
        setStatus('connected');
        setSocketError(null);
        schedulePoll();
      } catch (error) {
        if (!isActive()) return;
        setSocketError(errorText(error, 'Could not join poker table.'));
        setStatus(hasTableRef.current ? 'connected' : 'error');
      }
    };

    void joinAndPoll();

    return () => {
      cancelled = true;
      controller.abort();
      clearTimer();
      if (runIdRef.current === runId) stoppedRef.current = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableId, buyIn, joinCode, attempt, applySnapshot]);

  const beginPending = useCallback((key: PendingAction): boolean => {
    if (pendingRef.current) return false;
    pendingRef.current = key;
    setPending(key);
    return true;
  }, []);

  const endPending = useCallback(() => {
    pendingRef.current = null;
    setPending(null);
  }, []);

  const runSnapshotRequest = useCallback(
    async (
      key: PendingAction,
      url: string,
      init: RequestInit,
      fallbackError: string,
    ): Promise<boolean> => {
      if (stoppedRef.current) return false;
      if (!beginPending(key)) return false;
      const seq = ++requestSeqRef.current;
      try {
        const response = await fetch(url, init);
        const data = await readJson(response);
        if (!response.ok) {
          throw new Error(errorMessage(data, fallbackError));
        }
        if (stoppedRef.current) return false;
        const snapshot = data as Partial<Snapshot> | null;
        if (snapshot && snapshot.tableState) {
          applySnapshot(snapshot as Snapshot, seq);
        }
        setSocketError(null);
        return true;
      } catch (error) {
        if (!stoppedRef.current) {
          setSocketError(errorText(error, fallbackError));
        }
        return false;
      } finally {
        endPending();
      }
    },
    [applySnapshot, beginPending, endPending],
  );

  const act = useCallback(
    (action: PokerAction, amount = 0): Promise<boolean> =>
      runSnapshotRequest(
        'action',
        `/api/games/poker/tables/${encodeURIComponent(tableId)}/action`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, amount }),
        },
        'Poker action failed.',
      ),
    [runSnapshotRequest, tableId],
  );

  const sendChat = useCallback(
    (message: string): Promise<boolean> =>
      runSnapshotRequest(
        'chat',
        `/api/games/poker/tables/${encodeURIComponent(tableId)}/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message }),
        },
        'Could not send chat.',
      ),
    [runSnapshotRequest, tableId],
  );

  const nextHand = useCallback(
    (): Promise<boolean> =>
      runSnapshotRequest(
        'next-hand',
        `/api/games/poker/tables/${encodeURIComponent(tableId)}/next-hand`,
        { method: 'POST' },
        'Could not start the next hand.',
      ),
    [runSnapshotRequest, tableId],
  );

  const stopPolling = useCallback(() => {
    stoppedRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const deleteTable = useCallback(async (): Promise<boolean> => {
    if (stoppedRef.current) return false;
    if (!beginPending('delete')) return false;
    try {
      const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}`, {
        method: 'DELETE',
      });
      const data = await readJson(response);
      if (!response.ok) {
        throw new Error(errorMessage(data, 'Could not delete poker table.'));
      }
      stopPolling();
      return true;
    } catch (error) {
      setSocketError(errorText(error, 'Could not delete poker table.'));
      return false;
    } finally {
      endPending();
    }
  }, [beginPending, endPending, stopPolling, tableId]);

  const leave = useCallback(async (): Promise<boolean> => {
    if (stoppedRef.current) return false;
    if (!beginPending('leave')) return false;
    try {
      const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}/leave`, {
        method: 'POST',
        keepalive: true,
      });
      const data = await readJson(response);
      if (!response.ok) {
        throw new Error(errorMessage(data, 'Could not leave poker table.'));
      }
      stopPolling();
      return true;
    } catch (error) {
      setSocketError(errorText(error, 'Could not leave poker table.'));
      return false;
    } finally {
      endPending();
    }
  }, [beginPending, endPending, stopPolling, tableId]);

  return {
    status,
    tableState,
    chat,
    canDelete,
    socketError,
    pending,
    act,
    sendChat,
    nextHand,
    leave,
    deleteTable,
    retry,
  };
}
