export interface RetryPolicyOptions {
  /** Total attempts including the first. Default: 3. */
  readonly maxAttempts?: number;
  /** Base delay for exponential backoff in ms. Default: 100. */
  readonly baseDelayMs?: number;
  /** Upper bound for the backoff delay in ms. Default: 2000. */
  readonly maxDelayMs?: number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
}

export interface RetryContext {
  readonly attempt: number;
  readonly error: unknown;
}

const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUS_CODES.has(status);
}

export function isIdempotentMethod(method: string): boolean {
  const normalized = method.toUpperCase();
  return normalized === "GET" || normalized === "HEAD" || normalized === "OPTIONS";
}

export function computeBackoffMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  jitter = true,
): number {
  const exponential = Math.min(baseDelayMs * 2 ** (attempt - 1), maxDelayMs);

  if (!jitter) {
    return exponential;
  }

  // Full jitter: random value in [0, exponential].
  return Math.floor(Math.random() * exponential);
}

export function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

export interface ResolvedRetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly sleep: (milliseconds: number) => Promise<void>;
}

export function resolveRetryPolicy(options: RetryPolicyOptions = {}): ResolvedRetryPolicy {
  return {
    maxAttempts: Math.max(1, options.maxAttempts ?? 3),
    baseDelayMs: options.baseDelayMs ?? 100,
    maxDelayMs: options.maxDelayMs ?? 2000,
    sleep: options.sleep ?? defaultSleep,
  };
}
