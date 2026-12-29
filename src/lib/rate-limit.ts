// In-memory fixed-window rate limiter. Sufficient for a single-node deployment;
// swap the store for Redis if the platform is ever horizontally scaled.
type Bucket = { count: number; resetAt: number };

const globalForRateLimit = globalThis as unknown as {
  parlamentumRateLimitBuckets?: Map<string, Bucket>;
};

const buckets: Map<string, Bucket> =
  globalForRateLimit.parlamentumRateLimitBuckets ?? new Map<string, Bucket>();
globalForRateLimit.parlamentumRateLimitBuckets = buckets;

export type RateLimitResult = { ok: boolean; remaining: number };

export function consume(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: limit - 1 };
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    return { ok: false, remaining: 0 };
  }
  return { ok: true, remaining: limit - bucket.count };
}

export function clientIpFromRequest(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}
