/**
 * PARLAMENTUM CASINO — end-to-end smoke test
 * Run: npx tsx scripts/smoke.ts
 *
 * Requires a running server at http://localhost:3000 and an Amplify backend.
 * Reads ADMIN_USERNAME, ADMIN_PASSWORD from .env (or the shell).
 * Point the script at an Amplify branch with DATABASE_URL from
 * `aws amplifygen3 db token`, or AMPLIFY_LOCAL_BACKEND_URL for local run.
 */

import 'dotenv/config';
import { closeScriptPrisma, scriptPrisma as prisma } from '../src/lib/prisma';

const BASE = 'http://localhost:3000';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let errors = 0;

function pass(msg: string) {
  console.log(`  ✓  ${msg}`);
}

function fail(msg: string) {
  console.error(`  ✗  ${msg}`);
  errors++;
}

function assert(condition: boolean, msg: string) {
  if (condition) pass(msg);
  else fail(msg);
}

async function api(
  path: string,
  opts: RequestInit & { cookies?: string } = {},
): Promise<{ status: number; body: unknown; setCookie: string[] }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.cookies ? { Cookie: opts.cookies } : {}),
  };
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { ...headers, ...(opts.headers as Record<string, string> | undefined) },
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  let body: unknown;
  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) {
    body = await res.json();
  } else {
    body = await res.text();
  }
  return { status: res.status, body, setCookie };
}

function cookieStr(cookies: string[]): string {
  return cookies
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');
}

// ---------------------------------------------------------------------------
// Step 1: Register a unique user
// ---------------------------------------------------------------------------

console.log('\n── Step 1: Register unique player ──');
const ts = Date.now();
const newUser = {
  username: `smoke_${ts}`,
  email: `smoke_${ts}@test.invalid`,
  password: 'Smoke#1234',
};

const reg = await api('/api/users/register', {
  method: 'POST',
  body: JSON.stringify(newUser),
});
assert(reg.status === 201, `Registration returned 201 (got ${reg.status})`);

// ---------------------------------------------------------------------------
// Step 2: Admin login
// ---------------------------------------------------------------------------

console.log('\n── Step 2: Admin login ──');
const adminUser = process.env.ADMIN_USERNAME;
const adminPass = process.env.ADMIN_PASSWORD;

if (!adminUser || !adminPass) {
  console.error('ADMIN_USERNAME or ADMIN_PASSWORD not set in .env — aborting');
  await closeScriptPrisma();
  process.exit(1);
}

// NextAuth credentials login goes through POST /api/auth/callback/credentials
// We need to first GET /api/auth/csrf for a CSRF token, then POST login
const csrfRes = await api('/api/auth/csrf');
const csrfBody = csrfRes.body as { csrfToken?: string };
const csrfToken = csrfBody.csrfToken ?? '';
const csrfCookies = cookieStr(csrfRes.setCookie);

const loginParams = new URLSearchParams({
  identifier: adminUser,
  password: adminPass,
  csrfToken,
  callbackUrl: `${BASE}/admin`,
  json: 'true',
});

const loginRes = await fetch(`${BASE}/api/auth/callback/credentials`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: csrfCookies,
  },
  body: loginParams.toString(),
  redirect: 'manual',
});

const adminCookies = cookieStr([
  ...csrfRes.setCookie,
  ...(loginRes.headers.getSetCookie?.() ?? []),
]);

// Validate the session
const meRes = await api('/api/users/me', { cookies: adminCookies });
const meBody = meRes.body as { user?: { role?: string; username?: string } };
assert(meRes.status === 200, `Admin session valid (got ${meRes.status})`);
assert(meBody.user?.role === 'ADMIN', `Logged in as ADMIN (got ${meBody.user?.role})`);

// ---------------------------------------------------------------------------
// Step 3: Approve the new user
// ---------------------------------------------------------------------------

console.log('\n── Step 3: Approve new player ──');
const newUserRow = await prisma.user.findUnique({ where: { username: newUser.username } });
if (!newUserRow) {
  fail('New user not found in DB');
  await closeScriptPrisma();
  process.exit(1);
}

const approveRes = await api(`/api/admin/users/${newUserRow.id}/status`, {
  method: 'POST',
  body: JSON.stringify({ action: 'approve' }),
  cookies: adminCookies,
});
assert(approveRes.status === 200, `Approve returned 200 (got ${approveRes.status})`);

// ---------------------------------------------------------------------------
// Step 4: Allocate 1000 credits
// ---------------------------------------------------------------------------

console.log('\n── Step 4: Allocate 1000 credits ──');
const allocKey = `smoke-alloc-${ts}`;
const allocRes = await api('/api/admin/credits/allocate', {
  method: 'POST',
  body: JSON.stringify({ userId: newUserRow.id, amount: 1000, reason: 'smoke test', idempotencyKey: allocKey }),
  cookies: adminCookies,
});
assert(allocRes.status === 200, `Allocation returned 200 (got ${allocRes.status})`);
const allocBody = allocRes.body as { newBalance?: number };
assert(allocBody.newBalance === 1000, `Balance after allocation is 1000 (got ${allocBody.newBalance})`);

// ---------------------------------------------------------------------------
// Step 5: Player logs in
// ---------------------------------------------------------------------------

console.log('\n── Step 5: Player login ──');
const pCsrfRes = await api('/api/auth/csrf');
const pCsrfToken = (pCsrfRes.body as { csrfToken?: string }).csrfToken ?? '';
const pCsrfCookies = cookieStr(pCsrfRes.setCookie);

const pLoginParams = new URLSearchParams({
  identifier: newUser.username,
  password: newUser.password,
  csrfToken: pCsrfToken,
  callbackUrl: `${BASE}/casino`,
  json: 'true',
});

const pLoginRes = await fetch(`${BASE}/api/auth/callback/credentials`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: pCsrfCookies,
  },
  body: pLoginParams.toString(),
  redirect: 'manual',
});

const playerCookies = cookieStr([
  ...pCsrfRes.setCookie,
  ...(pLoginRes.headers.getSetCookie?.() ?? []),
]);

const pMeRes = await api('/api/users/me', { cookies: playerCookies });
const pMeBody = pMeRes.body as { user?: { role?: string; username?: string; status?: string } };
assert(pMeRes.status === 200, `Player session valid (got ${pMeRes.status})`);
assert(pMeBody.user?.username === newUser.username, `Logged in as correct player`);

// ---------------------------------------------------------------------------
// Step 6: Play one round each of coinflip, dice, slots, roulette
// ---------------------------------------------------------------------------

console.log('\n── Step 6: Play games ──');

// Coinflip
const cfKey = `smoke-cf-${ts}`;
const cfRes = await api('/api/games/coinflip/flip', {
  method: 'POST',
  body: JSON.stringify({ choice: 'heads', amount: 10, idempotencyKey: cfKey }),
  cookies: playerCookies,
});
assert([200, 201].includes(cfRes.status), `Coinflip returned OK (got ${cfRes.status})`);
pass(`Coinflip result: ${JSON.stringify((cfRes.body as Record<string, unknown>).outcome)}, won=${(cfRes.body as Record<string, unknown>).won}`);

// Dice
const diceKey = `smoke-dice-${ts}`;
const diceRes = await api('/api/games/dice/roll', {
  method: 'POST',
  body: JSON.stringify({ direction: 'over', target: 3, amount: 10, idempotencyKey: diceKey }),
  cookies: playerCookies,
});
assert([200, 201].includes(diceRes.status), `Dice returned OK (got ${diceRes.status})`);
pass(`Dice result: sum=${(diceRes.body as Record<string, unknown>).sum}, won=${(diceRes.body as Record<string, unknown>).won}`);

// Slots
const slotsKey = `smoke-slots-${ts}`;
const slotsRes = await api('/api/games/slots/spin', {
  method: 'POST',
  body: JSON.stringify({ amount: 10, idempotencyKey: slotsKey }),
  cookies: playerCookies,
});
assert([200, 201].includes(slotsRes.status), `Slots returned OK (got ${slotsRes.status})`);
pass(`Slots result: reels=${JSON.stringify((slotsRes.body as Record<string, unknown>).reels)}`);

// Roulette
const rouletteKey = `smoke-roulette-${ts}`;
const rouletteRes = await api('/api/games/roulette/play', {
  method: 'POST',
  body: JSON.stringify({
    bets: [{ type: 'red', amount: 10 }],
    idempotencyKey: rouletteKey,
  }),
  cookies: playerCookies,
});
assert([200, 201].includes(rouletteRes.status), `Roulette returned OK (got ${rouletteRes.status})`);
pass(`Roulette result: number=${(rouletteRes.body as Record<string, unknown>).result}, color=${(rouletteRes.body as Record<string, unknown>).color}`);

// ---------------------------------------------------------------------------
// Step 7: Play a blackjack session to completion
// ---------------------------------------------------------------------------

console.log('\n── Step 7: Blackjack session ──');
const bjKey = `smoke-bj-${ts}`;
const bjSessionRes = await api('/api/games/blackjack/session', {
  method: 'POST',
  body: JSON.stringify({ bet: 10, idempotencyKey: bjKey }),
  cookies: playerCookies,
});
assert([200, 201].includes(bjSessionRes.status), `BJ session created (got ${bjSessionRes.status})`);

const bjSession = bjSessionRes.body as { sessionId?: string; phase?: string };
let bjPhase = bjSession.phase;
const bjSessionId = bjSession.sessionId;

if (bjSessionId && bjPhase === 'player') {
  // Keep standing until done
  let attempts = 0;
  while (bjPhase === 'player' && attempts < 10) {
    attempts++;
    const actionRes = await api('/api/games/blackjack/action', {
      method: 'POST',
      body: JSON.stringify({ sessionId: bjSessionId, action: 'stand', handIndex: 0 }),
      cookies: playerCookies,
    });
    if (actionRes.status !== 200) {
      fail(`BJ action returned ${actionRes.status}`);
      break;
    }
    bjPhase = (actionRes.body as { phase?: string }).phase;
  }
  assert(bjPhase === 'done', `Blackjack session completed (phase=${bjPhase})`);
} else {
  assert(bjPhase === 'done', `Blackjack already done (phase=${bjPhase})`);
}

// ---------------------------------------------------------------------------
// Step 8: Balance assertion via DB
// ---------------------------------------------------------------------------

console.log('\n── Step 8: Balance assertion ──');
const balRes = await api('/api/credits/balance', { cookies: playerCookies });
const balBody = balRes.body as { balance?: number };
assert(balRes.status === 200, `Balance endpoint returned 200 (got ${balRes.status})`);

const dbBalance = await prisma.creditBalance.findUnique({ where: { userId: newUserRow.id } });
assert(dbBalance !== null, 'CreditBalance row exists in DB');
assert(
  dbBalance?.balance === balBody.balance,
  `API balance (${balBody.balance}) matches DB balance (${dbBalance?.balance})`,
);

// ---------------------------------------------------------------------------
// Step 9: Leaderboard
// ---------------------------------------------------------------------------

console.log('\n── Step 9: Leaderboard ──');
const lbRes = await api('/api/leaderboard', { cookies: playerCookies });
const lbBody = lbRes.body as { leaderboard?: unknown[] };
assert(lbRes.status === 200, `Leaderboard returned 200 (got ${lbRes.status})`);
assert(
  Array.isArray(lbBody.leaderboard) && lbBody.leaderboard.length > 0,
  `Leaderboard has at least one entry (got ${Array.isArray(lbBody.leaderboard) ? lbBody.leaderboard.length : 'non-array'})`,
);

// ---------------------------------------------------------------------------
// Step 10: Admin overview assertions
// ---------------------------------------------------------------------------

console.log('\n── Step 10: Admin overview ──');
const overviewRes = await api('/api/admin/overview', { cookies: adminCookies });
const ov = overviewRes.body as Record<string, number>;
assert(overviewRes.status === 200, `Overview returned 200 (got ${overviewRes.status})`);
assert((ov.totalUsers ?? 0) > 0, `totalUsers > 0 (got ${ov.totalUsers})`);
assert((ov.approvedPlayers ?? 0) > 0, `approvedPlayers > 0 (got ${ov.approvedPlayers})`);
assert((ov.creditsWagered ?? 0) > 0, `creditsWagered > 0 (got ${ov.creditsWagered})`);

// ---------------------------------------------------------------------------
// Step 11: Game-config change takes immediate effect
// ---------------------------------------------------------------------------

console.log('\n── Step 11: Game-config immediate-effect ──');

// Read current coinflip config first
const gamesRes = await api('/api/admin/games', { cookies: adminCookies });
assert(gamesRes.status === 200, `GET /api/admin/games returned 200 (got ${gamesRes.status})`);
const gamesBody = gamesRes.body as { games?: Array<{ gameSlug: string; payoutMultiplier?: number }> };
const cfGame = (gamesBody.games ?? []).find((g) => g.gameSlug === 'coinflip');
const originalMultiplier: number = cfGame?.payoutMultiplier ?? 1.9;
const newMultiplier = originalMultiplier === 1.5 ? 1.6 : 1.5;

// PUT updated payoutMultiplier
const patchRes = await api('/api/admin/games', {
  method: 'PUT',
  body: JSON.stringify({ gameSlug: 'coinflip', patch: { payoutMultiplier: newMultiplier } }),
  cookies: adminCookies,
});
assert(patchRes.status === 200, `PUT /api/admin/games returned 200 (got ${patchRes.status})`);

// Play a coinflip round and confirm the config stored in DB reflects the new value
const cfKey11 = `smoke-cf11-${ts}`;
const cfRes11 = await api('/api/games/coinflip/flip', {
  method: 'POST',
  body: JSON.stringify({ choice: 'heads', amount: 10, idempotencyKey: cfKey11 }),
  cookies: playerCookies,
});
assert([200, 201].includes(cfRes11.status), `Coinflip after config update returned OK (got ${cfRes11.status})`);

// Confirm DB row now has updated multiplier
const dbConfig = await prisma.gameConfig.findUnique({ where: { gameSlug: 'coinflip' } });
assert(
  dbConfig?.payoutMultiplier === newMultiplier,
  `DB gameConfig payoutMultiplier updated to ${newMultiplier} (got ${dbConfig?.payoutMultiplier})`,
);

// Restore original multiplier (non-fatal if it fails)
await api('/api/admin/games', {
  method: 'PUT',
  body: JSON.stringify({ gameSlug: 'coinflip', patch: { payoutMultiplier: originalMultiplier } }),
  cookies: adminCookies,
}).catch(() => null);

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

await closeScriptPrisma();

console.log('');
if (errors === 0) {
  console.log('✅  All smoke tests passed.');
  process.exit(0);
} else {
  console.error(`❌  ${errors} smoke test(s) failed.`);
  process.exit(1);
}
