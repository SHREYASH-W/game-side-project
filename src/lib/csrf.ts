import { NextResponse, type NextRequest } from 'next/server';

/**
 * Checks that the Origin or Referer header matches the host for state-mutating
 * requests (POST, PATCH, DELETE, PUT).  Returns a 403 response when the check
 * fails, or null when the request is acceptable.
 */
export function checkCsrf(request: NextRequest): NextResponse | null {
  const method = request.method.toUpperCase();
  if (!['POST', 'PATCH', 'DELETE', 'PUT'].includes(method)) return null;

  const host = request.headers.get('host');
  if (!host) return null; // no host header — allow (server-to-server or test)

  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');

  const source = origin ?? referer;
  if (!source) {
    // No origin/referer on a mutation from outside a browser context is fine
    // (curl, server, test). Only block clear mismatches.
    return null;
  }

  try {
    const sourceHost = new URL(source).host;
    if (sourceHost !== host) {
      return NextResponse.json({ error: 'csrf_origin_mismatch' }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ error: 'csrf_invalid_origin' }, { status: 403 });
  }

  return null;
}

/**
 * Throws a 403 Response when the Origin header doesn't match the Host.
 * Use in route handlers that need a throw-based API.
 * Server-to-server / curl requests (no origin header) are allowed through.
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (!origin || !host) return; // server-to-server or curl; skip
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new Response(JSON.stringify({ error: 'CSRF check failed' }), { status: 403 });
  }
  if (originHost !== host) {
    throw new Response(JSON.stringify({ error: 'CSRF check failed' }), { status: 403 });
  }
}
