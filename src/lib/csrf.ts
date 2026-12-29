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
