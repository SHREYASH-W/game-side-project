'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { io, Socket } from 'socket.io-client';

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
  /** Transparent table rake configuration and rake taken from this hand. */
  rakePercent?: number;
  rakeCap?: number;
  handRake?: number;
}

interface PlayerSnapshot {
  tableState: PokerTableState;
}

interface ChatMessage {
  userId: string;
  username: string;
  message: string;
  at: string;
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export function useTableSocket(tableId: string, options: {
  buyIn: number;
  joinCode?: string;
}) {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [tableState, setTableState] = useState<PokerTableState | null>(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [socketError, setSocketError] = useState<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const connect = useCallback(async () => {
    setStatus('connecting');
    setSocketError(null);

    try {
      // Get a fresh ticket
      const ticketRes = await fetch('/api/games/poker/ticket', { method: 'POST' });
      if (!ticketRes.ok) {
        setStatus('error');
        setSocketError('Failed to get connection ticket');
        return;
      }
      const { ticket } = await ticketRes.json();

      const socket = io({
        auth: { ticket },
        reconnection: false,
      });

      socketRef.current = socket;

      socket.on('connect', () => {
        setStatus('connected');
        socket.emit('table:join', { tableId, buyIn: options.buyIn, joinCode: options.joinCode });
      });

      socket.on('table:state', (snap: PlayerSnapshot) => {
        setTableState(snap.tableState);
      });

      socket.on('table:chat', (msg: ChatMessage) => {
        setChat((prev) => [...prev.slice(-99), msg]);
      });

      socket.on('error', (err: { message: string }) => {
        setSocketError(err.message);
      });

      socket.on('disconnect', (reason: string) => {
        setStatus('disconnected');
        if (reason !== 'io client disconnect') {
          // Auto-reconnect after 2 seconds
          reconnectTimer.current = setTimeout(connect, 2000);
        }
      });

      socket.on('connect_error', (err: Error) => {
        setStatus('error');
        setSocketError(err.message);
        // Retry after 3 seconds
        reconnectTimer.current = setTimeout(connect, 3000);
      });
    } catch {
      setStatus('error');
      setSocketError('Connection failed');
      reconnectTimer.current = setTimeout(connect, 3000);
    }
  }, [tableId, options.buyIn, options.joinCode]);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
      socketRef.current?.disconnect();
    };
  }, [connect]);

  const act = useCallback((action: string, amount?: number) => {
    socketRef.current?.emit('table:act', { tableId, action, amount });
  }, [tableId]);

  const sendChat = useCallback((message: string) => {
    socketRef.current?.emit('table:chat', { tableId, message });
  }, [tableId]);

  const leave = useCallback(() => {
    socketRef.current?.emit('table:leave', { tableId });
  }, [tableId]);

  return { status, tableState, chat, socketError, act, sendChat, leave };
}
