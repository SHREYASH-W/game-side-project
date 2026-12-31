'use client';

import { useState, useEffect, useCallback, useRef } from 'react';

export interface PokerSeat {
  userId: string;
  username: string;
  stack: number;
  seatIndex: number;
  folded: boolean;
  allIn: boolean;
  holeCards: { rank: number; suit: string }[] | null;
}

export interface PokerTableState {
  id: string;
  name: string;
  maxSeats: number;
  seats: (PokerSeat | null)[];
  community: { rank: number; suit: string }[];
  potContributions: Record<string, number>;
  currentPlayerIndex: number;
  phase: 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  currentBet: number;
  minRaise: number;
  dealerButton: number;
  actedSet: string[];
  handNo: number;
  rakePercent?: number;
  rakeCap?: number;
  handRake?: number;
}

interface ChatMessage {
  userId: string;
  username: string;
  message: string;
  at: string;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

type Snapshot = { tableState: PokerTableState; chat: ChatMessage[]; canDelete: boolean };
type PokerAction = 'fold' | 'check' | 'call' | 'bet' | 'raise';

/**
 * Amplify Gen 3 hosting does not run a custom Socket.IO listener. Poker table
 * state is durable in Amplify Postgres, so this hook joins over HTTP and polls
 * for updates instead of opening a WebSocket.
 */
export function useTableSocket(tableId: string, options: {
  buyIn: number;
  joinCode?: string;
}) {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [tableState, setTableState] = useState<PokerTableState | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [canDelete, setCanDelete] = useState(false);
  const [socketError, setSocketError] = useState<string | null>(null);
  const stoppedRef = useRef(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applySnapshot = useCallback((snapshot: Snapshot) => {
    setTableState(snapshot.tableState);
    setChat(snapshot.chat ?? []);
    setCanDelete(snapshot.canDelete ?? false);
  }, []);

  const connect = useCallback(async () => {
    stoppedRef.current = false;
    setStatus('connecting');
    setSocketError(null);

    try {
      const joined = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ buyIn: options.buyIn, joinCode: options.joinCode }),
      });
      const joinedData = await joined.json();
      if (!joined.ok) {
        throw new Error(joinedData.message ?? joinedData.error ?? 'Could not join poker table.');
      }
      if (stoppedRef.current) return;
      applySnapshot(joinedData as Snapshot);
      setStatus('connected');

      const poll = async () => {
        if (stoppedRef.current) return;
        try {
          const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}`, {
            cache: 'no-store',
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message ?? data.error ?? 'Could not refresh poker table.');
          if (stoppedRef.current) return;
          applySnapshot(data as Snapshot);
          setStatus('connected');
          setSocketError(null);
        } catch (error) {
          if (!stoppedRef.current) {
            setStatus('error');
            setSocketError(error instanceof Error ? error.message : 'Could not refresh poker table.');
          }
        } finally {
          if (!stoppedRef.current) pollTimer.current = setTimeout(poll, 1000);
        }
      };
      pollTimer.current = setTimeout(poll, 1000);
    } catch (error) {
      if (!stoppedRef.current) {
        setStatus('error');
        setSocketError(error instanceof Error ? error.message : 'Could not join poker table.');
      }
    }
  }, [applySnapshot, options.buyIn, options.joinCode, tableId]);

  useEffect(() => {
    void connect();
    return () => {
      stoppedRef.current = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, [connect]);

  const act = useCallback(async (action: PokerAction, amount = 0) => {
    try {
      const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, amount }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Poker action failed.');
      applySnapshot(data as Snapshot);
      setSocketError(null);
    } catch (error) {
      setSocketError(error instanceof Error ? error.message : 'Poker action failed.');
    }
  }, [applySnapshot, tableId]);

  const sendChat = useCallback(async (message: string) => {
    try {
      const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Could not send chat.');
      applySnapshot(data as Snapshot);
    } catch (error) {
      setSocketError(error instanceof Error ? error.message : 'Could not send chat.');
    }
  }, [applySnapshot, tableId]);

  const nextHand = useCallback(async () => {
    try {
      const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}/next-hand`, {
        method: 'POST',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Could not start the next hand.');
      applySnapshot(data as Snapshot);
      setSocketError(null);
    } catch (error) {
      setSocketError(error instanceof Error ? error.message : 'Could not start the next hand.');
    }
  }, [applySnapshot, tableId]);

  const deleteTable = useCallback(async (): Promise<boolean> => {
    try {
      const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}`, {
        method: 'DELETE',
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Could not delete poker table.');
      stoppedRef.current = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
      return true;
    } catch (error) {
      setSocketError(error instanceof Error ? error.message : 'Could not delete poker table.');
      return false;
    }
  }, [tableId]);

  const leave = useCallback(async (): Promise<boolean> => {
    try {
      const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}/leave`, {
        method: 'POST',
        keepalive: true,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Could not leave poker table.');
      stoppedRef.current = true;
      if (pollTimer.current) clearTimeout(pollTimer.current);
      return true;
    } catch (error) {
      setSocketError(error instanceof Error ? error.message : 'Could not leave poker table.');
      return false;
    }
  }, [tableId]);

  return { status, tableState, chat, canDelete, socketError, act, sendChat, nextHand, leave, deleteTable };
}
