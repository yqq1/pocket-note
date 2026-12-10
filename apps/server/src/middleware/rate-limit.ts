export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec?: number;
}

interface Bucket {
  failures: number[];
  lockedUntil: number | null;
}

export class LoginRateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly maxFailures = 5,
    private readonly windowMs = 15 * 60 * 1000,
    private readonly lockMs = 15 * 60 * 1000,
  ) {}

  check(key: string, now = Date.now()): RateLimitResult {
    const bucket = this.buckets.get(key);
    if (!bucket) return { allowed: true };

    if (bucket.lockedUntil !== null) {
      if (bucket.lockedUntil > now) {
        return {
          allowed: false,
          retryAfterSec: Math.ceil((bucket.lockedUntil - now) / 1000),
        };
      }
      bucket.lockedUntil = null;
      bucket.failures = [];
    }

    bucket.failures = bucket.failures.filter((ts) => now - ts < this.windowMs);
    return { allowed: true };
  }

  recordFailure(key: string, now = Date.now()): RateLimitResult {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { failures: [], lockedUntil: null };
      this.buckets.set(key, bucket);
    }

    bucket.failures = bucket.failures.filter((ts) => now - ts < this.windowMs);
    bucket.failures.push(now);

    if (bucket.failures.length >= this.maxFailures) {
      bucket.lockedUntil = now + this.lockMs;
      return {
        allowed: false,
        retryAfterSec: Math.ceil(this.lockMs / 1000),
      };
    }

    return { allowed: true };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }
}
