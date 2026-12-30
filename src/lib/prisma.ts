import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  createDatabaseConnector,
  type DatabaseConnectorOptions,
} from '@aws-amplifygen3/db-js';
import pg from 'pg';

// ---------------------------------------------------------------------------
// AWS Amplify managed PostgreSQL connection
//
// Amplify Gen 3 gives every backend branch its own PostgreSQL 17 database and
// injects AMPLIFY_BACKEND_BRANCH_ARN, AMPLIFY_DATABASE_HOST,
// AMPLIFY_DATABASE_PORT, AMPLIFY_DATABASE_NAME in deployments (and
// AMPLIFY_BACKEND_URL under `aws amplifygen3 local run`).
//
// `createDatabaseConnector().pgConfig()` returns a `pg` pool config whose
// password callback mints short-lived AWS Sign-In tokens automatically, so no
// DATABASE_URL or long-lived password ever needs to be stored in .env.
// ---------------------------------------------------------------------------

export async function createAmplifyPrisma(
  options?: DatabaseConnectorOptions,
): Promise<{ client: PrismaClient; pool: pg.Pool }> {
  const config = await createDatabaseConnector(options).pgConfig();
  const pool = new pg.Pool(config);
  const client = new PrismaClient({ adapter: new PrismaPg(pool) });
  return { client, pool };
}

const globalForPrisma = globalThis as unknown as {
  amplifyPrismaPromise?: Promise<PrismaClient>;
};

async function getPrisma(): Promise<PrismaClient> {
  if (!globalForPrisma.amplifyPrismaPromise) {
    const promise = createAmplifyPrisma().then(({ client }) => client);
    // Only cache successful initialisation; a missing env var or transient
    // sign-in failure should be retried on the next request.
    promise.catch(() => {
      if (globalForPrisma.amplifyPrismaPromise === promise) {
        globalForPrisma.amplifyPrismaPromise = undefined;
      }
    });
    globalForPrisma.amplifyPrismaPromise = promise;
  }
  return globalForPrisma.amplifyPrismaPromise;
}

/**
 * Lazy proxy that resolves the real PrismaClient on the first query.
 * Next.js server bundles don't support top-level await, while every call site
 * uses the synchronous `prisma.model.method()` / `prisma.$transaction()` shape.
 */
function createLazyPrisma(
  getClient: () => Promise<PrismaClient>,
  path: PropertyKey[] = [],
): PrismaClient {
  return new Proxy(function noop() {}, {
    get(_target, prop) {
      // Don't make the proxy thenable, and leave inspection symbols alone.
      if (prop === 'then' || typeof prop === 'symbol') return undefined;
      return createLazyPrisma(getClient, [...path, prop]);
    },
    apply(_target, _thisArg, args: unknown[]) {
      return getClient().then((client) => {
        let current: unknown = client;
        for (const key of path) {
          current = (current as Record<PropertyKey, unknown>)[key];
        }
        if (typeof current !== 'function') {
          throw new TypeError(`Prisma member "${path.join('.')}" is not a function`);
        }
        return (current as (...a: unknown[]) => unknown).apply(client, args);
      });
    },
  }) as unknown as PrismaClient;
}

export const prisma: PrismaClient = createLazyPrisma(getPrisma);

// ---------------------------------------------------------------------------
// Standalone CLI scripts (seed, smoke test, Prisma Studio)
// ---------------------------------------------------------------------------

let scriptPrismaPromise: Promise<{
  client: PrismaClient;
  close: () => Promise<void>;
}> | undefined;

/**
 * Connect a standalone CLI script to an Amplify branch without requiring
 * `aws amplifygen3 local run`.
 *
 * Two supported ways to point a script at a branch:
 *   1. `DATABASE_URL="$(aws amplifygen3 db token --output text --query uri)"`
 *      — a short-lived token URI for a deployed branch.
 *   2. `AMPLIFY_LOCAL_BACKEND_URL=http://localhost:<port>` — the URL printed by
 *      `aws amplifygen3 local run` for the local backend.
 *
 * With neither set, the standard `createDatabaseConnector()` env vars apply.
 */
export function createScriptPrisma(): Promise<{
  client: PrismaClient;
  close: () => Promise<void>;
}> {
  scriptPrismaPromise ??= (async () => {
    let closed = false;
    const makeClose = (client: PrismaClient, pool: pg.Pool) => async () => {
      if (closed) return;
      closed = true;
      await client.$disconnect();
      await pool.end();
    };

    const tokenUri = process.env.DATABASE_URL;
    if (tokenUri) {
      // pg rejects `sslrootcert=system` (ENOENT: ... open 'system'), which the
      // CLI includes in its token URI. Let pg verify the cert via Node's trust
      // store instead.
      const parsed = new URL(tokenUri);
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('sslrootcert');
      const pool = new pg.Pool({
        connectionString: parsed.toString(),
        ssl: { rejectUnauthorized: true },
      });
      const client = new PrismaClient({ adapter: new PrismaPg(pool) });
      return { client, close: makeClose(client, pool) };
    }

    const localUrl =
      process.env.AMPLIFY_LOCAL_BACKEND_URL ??
      (process.env.AMPLIFY_BACKEND_URL &&
      /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(
        process.env.AMPLIFY_BACKEND_URL,
      )
        ? process.env.AMPLIFY_BACKEND_URL
        : undefined);

    const { client, pool } = await createAmplifyPrisma(
      localUrl ? { backendUrl: localUrl, local: true } : undefined,
    );
    return { client, close: makeClose(client, pool) };
  })();

  return scriptPrismaPromise;
}

/** Lazy Prisma proxy for scripts that cannot use top-level await. */
export const scriptPrisma: PrismaClient = createLazyPrisma(
  () => createScriptPrisma().then(({ client }) => client),
);

export async function closeScriptPrisma(): Promise<void> {
  if (!scriptPrismaPromise) return;
  const { close } = await scriptPrismaPromise;
  await close();
}
