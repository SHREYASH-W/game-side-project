# PARLAMENTUM CASINO

A full-stack casino simulation platform built for demonstration and portfolio purposes.

> **Virtual credits disclaimer** — no real money is involved at any point. All credits are simulated, have no monetary value, and exist solely for demonstration purposes.

---

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 App Router |
| Language | TypeScript |
| Database | AWS Amplify managed PostgreSQL 17 + Prisma (driver adapter) |
| Multiplayer poker | Amplify PostgreSQL-backed HTTP API with 1-second polling |
| Auth | NextAuth.js v5 (app-owned `User` table) |
| Charts | Recharts |
| Styling | Tailwind CSS |

Everything — hosting, database, migrations and secrets — lives inside **AWS Amplify**. There is no separate/external database service (no Neon, no static database URL or password).

---

## Prerequisites

- Node.js 24+
- AWS CLI v2 with the `aws amplifygen3` commands (`aws amplifygen3 help`)
- AWS credentials (`aws login` or `aws sso login`)
- Docker or Finch (only for running the local backend)

---

## How the database connection works

Each Amplify environment (`preview`, `production`, …) has its own isolated PostgreSQL 17 database. Amplify injects `AMPLIFY_BACKEND_BRANCH_ARN`, `AMPLIFY_DATABASE_HOST`, `AMPLIFY_DATABASE_PORT` and `AMPLIFY_DATABASE_NAME` into every deployment, and `AMPLIFY_BACKEND_URL` under `aws amplifygen3 local run`.

`src/lib/prisma.ts` uses `@aws-amplifygen3/db-js` (`createDatabaseConnector().pgConfig()`) together with `@prisma/adapter-pg`. The connector mints short-lived AWS Sign-In tokens for each new connection automatically, so all existing Prisma queries — including `SELECT … FOR UPDATE`, serializable transactions, raw SQL and immutable ledger triggers — work unchanged without ever storing a database password.

The app continues to use its own NextAuth credentials flow against the `User` table in the Amplify database; Amplify's managed sign-up is disabled in `amplify.jsonc` so there is only one account system.

---

## Setup and deployment

### 1. Install dependencies

```bash
npm install
```

### 2. Set app secrets in Amplify

Environment variables are managed in Amplify (not in `amplify.jsonc` and not in `.env`). Set at least these for each environment:

```bash
printf %s "<long-random-secret>" | aws amplifygen3 var set NEXTAUTH_SECRET --secret --env preview
printf %s "<owner-password>"      | aws amplifygen3 var set ADMIN_PASSWORD --secret --env preview
aws amplifygen3 var set ADMIN_USERNAME=owner --env preview
aws amplifygen3 var set ADMIN_EMAIL=owner@parlamentum.local --env preview
aws amplifygen3 var set NEXT_PUBLIC_APP_NAME="PARLAMENTUM CASINO" --env preview
```

Repeat with `--env production` for production (use different secrets per environment). `NEXTAUTH_URL` is optional on Amplify; set it to your deployed URL if needed. No `DATABASE_URL` or `DIRECT_URL` should be set.

### 3. Deploy

`amplify.jsonc` enables the Amplify backend (managed PostgreSQL) and builds the Next.js app with `@aws-amplifygen3/adapter-nextjs`.

```bash
# First deploy creates the app, its backend branch and database, applies
# migrations/, then builds and deploys the site.
aws amplifygen3 deploy                # preview
aws amplifygen3 deploy --env production
```

Every deployment applies new files from `migrations/` automatically (in name order, each in its own transaction). The initial migrations create the schema and idempotently insert the 6 game configs and platform settings, so a fresh branch is playable immediately.

### 4. Seed the owner admin account

The reference game data is already in a migration. To create the admin user and demo players in a deployed branch, run the seed script with a **short-lived** token URI from the Amplify CLI:

```bash
DATABASE_URL="$(aws amplifygen3 db token --env production --output text --query uri)" \
  ADMIN_USERNAME=owner ADMIN_EMAIL=owner@parlamentum.local ADMIN_PASSWORD='<password>' \
  npm run db:seed
```

The seed is idempotent (`upsert`), so it can be re-run safely. Amplify deployments do **not** run `seed.sql` or `prisma/seed.ts`; run it explicitly per branch.

---

## Local development

Start the local Amplify backend (PostgreSQL + app dev server) with:

```bash
npm run amplify:local
```

This applies `migrations/`, starts PostgreSQL and prints the local backend URL and app URL. To seed the local backend from another terminal:

```bash
AMPLIFY_LOCAL_BACKEND_URL=<local backend URL printed by local run> npm run db:seed
```

Poker tables are stored in the Amplify PostgreSQL database and refreshed over HTTP polling, so the same flow works in Amplify and local development without a separate Socket.IO listener.

---

## Database migrations and tools

Amplify uses ordered SQL files in `migrations/` named `<14-digit UTC timestamp>_<description>.sql`:

```bash
npm run db:migration:create -- --description "add new column"
# edit the generated migrations/<timestamp>_add_new_column.sql
npm run db:migrate        # apply to the local backend
# commit, then `aws amplifygen3 deploy` to apply to preview/production
```

Never edit an already-applied migration (checksum mismatch on deploy), never put `COMMIT` inside a migration, and don't use `prisma migrate dev` / `prisma migrate deploy` — Amplify manages migrations instead.

Inspect or query a deployed database:

```bash
aws amplifygen3 db connect --env production
aws amplifygen3 db query "select count(*) from \"User\"" --env production
aws amplifygen3 db dump --env production --output-file backup.sql

# Prisma Studio against a deployed branch (token URI is short-lived):
DATABASE_URL="$(aws amplifygen3 db token --output text --query uri)" npm run db:studio
```

---

## Seeded accounts

| Username | Role | Status | Starting Credits | Password |
|---|---|---|---|---|
| *(ADMIN_USERNAME env)* | ADMIN | APPROVED | — | *(ADMIN_PASSWORD env)* |
| player_zero | PLAYER | APPROVED | 5 000 | Player#1234 |
| player_one / player_two / player_three | PLAYER | PENDING | 0 | Player#1234 |

---

## Admin workflow walkthrough

1. **Approve a pending player** — sign in as admin, navigate to `/admin/players`, find a PENDING user, click **Approve**. The player can now log in.
2. **Allocate credits** — open the player drawer (click **View**), enter a positive amount in the *Adjust Credits* form, and click **Apply**.
3. **Change a game config** — navigate to `/admin/games`. Adjust any numeric field or the JSON `customConfig` for a game, then click **Save**. The change takes effect for the next play session without a restart.

---

## Security notes

- **IAM-backed DB auth** — no static database URL or password exists in `.env`; Amplify mints short-lived tokens for the `amplify_admin` role on each new connection.
- **Server-only database access** — all queries go through Next.js server code; no Data API grants are given to `anon`/`authenticated`.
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
# Type-check, tests and build
npx tsc --noEmit
npm test
npm run build

# End-to-end smoke test against a running server and an Amplify branch
DATABASE_URL="$(aws amplifygen3 db token --output text --query uri)" \
  npx tsx scripts/smoke.ts
```
