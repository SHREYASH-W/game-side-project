import { createHmac, timingSafeEqual } from 'crypto';

// ---------------------------------------------------------------------------
// Ticket format: base64url JSON {userId, username, exp: now+60s} + HMAC
// Format: <base64url_payload>.<base64url_signature>
// ---------------------------------------------------------------------------

function base64urlEncode(data: string): string {
  return Buffer.from(data, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

function base64urlDecode(data: string): string {
  const padded = data.replace(/-/g, '+').replace(/_/g, '/');
  const pad = padded.length % 4;
  const padded2 = pad ? padded + '='.repeat(4 - pad) : padded;
  return Buffer.from(padded2, 'base64').toString('utf8');
}

function getSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('NEXTAUTH_SECRET not configured');
  return secret;
}

function hmacSign(payload: string): string {
  return createHmac('sha256', getSecret())
    .update(payload)
    .digest('base64url');
}

export interface TicketPayload {
  userId: string;
  username: string;
  exp: number;
}

/** Create a signed ticket valid for 60 seconds. */
export function sign(payload: Omit<TicketPayload, 'exp'>): string {
  const full: TicketPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + 60,
  };
  const encoded = base64urlEncode(JSON.stringify(full));
  const sig = hmacSign(encoded);
  return `${encoded}.${sig}`;
}

/** Verify and decode a ticket. Throws on invalid or expired tickets. */
export function verify(token: string): TicketPayload {
  const dot = token.lastIndexOf('.');
  if (dot === -1) throw new Error('Invalid ticket format');

  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);

  // Constant-time comparison
  const expected = hmacSign(encoded);
  const sigBuf = Buffer.from(sig, 'base64url');
  const expBuf = Buffer.from(expected, 'base64url');

  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Invalid ticket signature');
  }

  const payload: TicketPayload = JSON.parse(base64urlDecode(encoded));

  if (Math.floor(Date.now() / 1000) > payload.exp) {
    throw new Error('Ticket expired');
  }

  return payload;
}
