import http from 'http';
import next from 'next';
import { Server as SocketIOServer, Socket } from 'socket.io';

import { verify } from './src/lib/ticket';
import { getTable, createTable, listPublicTables, joinTable, actAndSettle, startHandWithSession, leaveTable, listTables, sweepOrphanedPokerLiability } from './src/lib/games/poker/store';
import { getGameConfig, pokerConfigSchema } from './src/lib/games/config';
import { refreshTheoreticalRtp } from './src/lib/analytics';
import { randomBytes } from 'crypto';

const dev = process.env.NODE_ENV !== 'production';
const port = parseInt(process.env.PORT ?? '3000', 10);

const app = next({ dev });
const handle = app.getRequestHandler();

function sanitizeChat(msg: string): string {
  return msg.replace(/[<>]/g, '').slice(0, 200);
}

function generateTableId(): string {
  return `tbl_${randomBytes(6).toString('hex')}`;
}

interface AuthSocket extends Socket {
  userId: string;
  username: string;
}

app.prepare().then(async () => {
  // Poker stacks live only in process memory, so a restart strands every
  // funded buy-in on the ledger. Sweep the residual liability back to the
  // players before any table exists in this process (the sweep's own refund
  // rows zero the liability out, so it can never double-pay).
  try {
    await sweepOrphanedPokerLiability();
  } catch (err) {
    console.error('[poker] startup liability sweep failed:', err);
  }

  // Recompute and persist every game's theoretical RTP from its live
  // configuration, so the admin analytics always read the current math.
  try {
    await refreshTheoreticalRtp();
  } catch (err) {
    console.error('[analytics] startup theoretical RTP refresh failed:', err);
  }

  const server = http.createServer((req, res) => {
    // Socket health endpoint
    if (req.url === '/api/socket-health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    handle(req, res);
  });

  const io = new SocketIOServer(server, {
    cors: { origin: '*' },
  });

  // -------------------------------------------------------------------------
  // Socket authentication middleware
  // -------------------------------------------------------------------------

  io.use((socket, next) => {
    const token = (socket.handshake.auth as Record<string, string>).ticket;
    if (!token) {
      return next(new Error('Missing ticket'));
    }
    try {
      const payload = verify(token);
      (socket as AuthSocket).userId = payload.userId;
      (socket as AuthSocket).username = payload.username;
      next();
    } catch (err) {
      next(new Error('Invalid or expired ticket'));
    }
  });

  // -------------------------------------------------------------------------
  // Socket events
  // -------------------------------------------------------------------------

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as AuthSocket;
    console.log(`[socket] connected: ${socket.userId} (${socket.id})`);

    socket.on('table:join', async (payload: { tableId?: string; joinCode?: string; buyIn: number }) => {
      try {
        const { tableId, joinCode, buyIn } = payload;

        let table = tableId ? getTable(tableId) : undefined;

        if (!table) {
          return socket.emit('error', { message: 'Table not found' });
        }

        if (table.isPrivate && table.joinCode !== joinCode) {
          return socket.emit('error', { message: 'Invalid join code' });
        }

        await joinTable(table, socket.userId, socket.username, buyIn);

        socket.join(table.id);
        broadcastState(io, table, socket.userId);

        // Auto-start hand if 2+ players and in waiting phase
        if (table.phase === 'waiting' && table.activeSeats().length >= 2) {
          try {
            await startHandWithSession(table);
            broadcastAllSnapshots(io, table);
          } catch {
            // Not enough players or already started
          }
        }
      } catch (err) {
        socket.emit('error', { message: err instanceof Error ? err.message : 'Error joining table' });
      }
    });

    socket.on('table:act', async (payload: { tableId: string; action: string; amount?: number }) => {
      try {
        const { tableId, action, amount } = payload;
        const table = getTable(tableId);
        if (!table) return socket.emit('error', { message: 'Table not found' });

        await actAndSettle(table, socket.userId, action as import('./src/lib/games/poker/engine').Action, amount ?? 0);
        broadcastAllSnapshots(io, table);
      } catch (err) {
        socket.emit('error', { message: err instanceof Error ? err.message : 'Action failed' });
      }
    });

    socket.on('table:leave', async (payload: { tableId: string }) => {
      try {
        const { tableId } = payload;
        const table = getTable(tableId);
        if (!table) return;

        // Refunds the leaving seat's stack so bought-in credits are never
        // destroyed, then drops the seat.
        await leaveTable(table, socket.userId);
        socket.leave(tableId);
        broadcastAllSnapshots(io, table);
      } catch (err) {
        socket.emit('error', { message: err instanceof Error ? err.message : 'Error leaving table' });
      }
    });

    socket.on('table:chat', (payload: { tableId: string; message: string }) => {
      const { tableId, message } = payload;
      const table = getTable(tableId);
      if (!table) return;

      const sanitized = sanitizeChat(message ?? '');
      if (!sanitized) return;

      io.to(tableId).emit('table:chat', {
        userId: socket.userId,
        username: socket.username,
        message: sanitized,
        at: new Date().toISOString(),
      });
    });

    socket.on('disconnect', async () => {
      console.log(`[socket] disconnected: ${socket.userId}`);
      // A dropped socket must not strand the player's bought-in stack in
      // table memory: refund every seat they hold, exactly like table:leave.
      try {
        for (const table of listTables()) {
          if (table.seatFor(socket.userId)) {
            await leaveTable(table, socket.userId);
            broadcastAllSnapshots(io, table);
          }
        }
      } catch (err) {
        console.error('[socket] stack refund on disconnect failed:', err);
      }
    });
  });

  server.listen(port, () => {
    console.log(`> Server running on http://localhost:${port} (${dev ? 'dev' : 'prod'})`);
  });
});

// ---------------------------------------------------------------------------
// Broadcast helpers
// ---------------------------------------------------------------------------

function broadcastState(
  io: SocketIOServer,
  table: ReturnType<typeof getTable> & object,
  _initiatorId: string,
): void {
  if (!table) return;
  broadcastAllSnapshots(io, table);
}

function broadcastAllSnapshots(io: SocketIOServer, table: NonNullable<ReturnType<typeof getTable>>): void {
  const sockets = io.sockets.sockets;
  for (const [, sock] of sockets) {
    const authSock = sock as AuthSocket;
    if (sock.rooms.has(table.id)) {
      const snap = table.snapshot(authSock.userId);
      sock.emit('table:state', snap);
    }
  }
}
