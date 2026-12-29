# PARLAMENTUM CASINO

A full-stack casino simulation platform built for demonstration and portfolio purposes.

> **Virtual credits disclaimer** — no real money is involved at any point. All credits are simulated, have no monetary value, and exist solely for demonstration purposes.

---

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 14 App Router |
| Language | TypeScript |
| Database ORM | Prisma + PostgreSQL |
| Realtime | Socket.io |
| Auth | NextAuth.js v5 |
| Charts | Recharts |
| Styling | Tailwind CSS |

---

## Prerequisites

- Node.js 18+
- Docker (for the local PostgreSQL instance)

---

## Setup

```bash
# 1. Start a local PostgreSQL instance
docker run --name parlamentum-postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=parlamentum \
  -p 5432:5432 \
  -d postgres:15

# 2. Copy and fill in environment variables
cp .env.example .env
# Edit .env — set DATABASE_URL, NEXTAUTH_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD

# 3. Install dependencies
npm install

# 4. Run migrations
npx prisma migrate dev

# 5. Seed the database
npm run db:seed
```

---

## Running

### Development (all games except multiplayer poker)

```bash
npm run dev
```

### Development with Socket.io (multiplayer poker enabled)

```bash
npm run dev:socket
```

### Production

```bash
npm run build && npm start
```

For multiplayer poker in production, use `npm run start:socket` instead of `npm start`.

---

## Seeded accounts

| Username | Role | Status | Starting Credits | Password |
|---|---|---|---|---|
| *(ADMIN_USERNAME env)* | OWNER | APPROVED | — | *(ADMIN_PASSWORD env)* |
| player_zero | PLAYER | APPROVED | 5 000 | Player#1234 |
| pending_alice | PLAYER | PENDING | 0 | Player#1234 |
| pending_bob | PLAYER | PENDING | 0 | Player#1234 |
| pending_carol | PLAYER | PENDING | 0 | Player#1234 |

---

## Admin workflow walkthrough

1. **Approve a pending player** — sign in as admin, navigate to `/admin/players`, find a PENDING user, click **Approve**. The player can now log in.
2. **Allocate credits** — open the player drawer (click **View**), enter a positive amount in the *Adjust Credits* form, and click **Apply**.
3. **Change a game config** — navigate to `/admin/games`. Adjust any numeric field or the JSON `customConfig` for a game, then click **Save**. The change takes effect for the next play session without a restart.

---

## Security notes

- **CSPRNG idempotency keys** — all client-generated idempotency keys use `crypto.randomUUID()` or a timestamp-seeded random, ensuring uniqueness per submission.
- **Atomic immutable ledger** — every credit change goes through a serializable database transaction; completed ledger rows are never modified.
- **Idempotency enforcement** — the `idempotencyKey` column carries a unique constraint; duplicate submissions are detected and return the cached result.
- **Rate limiting on auth endpoints** — `/api/auth/*` and `/api/users/register` apply an in-memory fixed-window limiter (10 login attempts / 60 s per IP; 5 registrations / hour per IP).
- **CSRF same-origin checks** — all mutating admin routes (`PUT`, `POST`, `PATCH`, `DELETE`) call `assertSameOrigin()`, which rejects requests whose `Origin` header doesn't match the `Host`.
- **bcrypt cost factor 12** — all password hashes use `bcrypt.hash(password, 12)`.
- **No passwordHash in API responses** — all Prisma queries on User records use explicit `select` to exclude `passwordHash`.

---

## Verification

```bash
# Type-check and build
npm run build

# Unit tests
npm test

# Start the production build
npx next start -p 3000 &

# End-to-end smoke test
npx tsx scripts/smoke.ts
```
