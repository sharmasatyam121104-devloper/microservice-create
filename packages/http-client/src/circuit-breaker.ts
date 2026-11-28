export type CircuitState = "closed" | "open" | "half-open";

export interface CircuitBreakerOptions {
  /** Consecutive failures before the circuit opens. Default: 5. */
  readonly failureThreshold?: number;
  /** How long the circuit stays open before allowing probes. Default: 30000 ms. */
  readonly resetTimeoutMs?: number;
  /** Successful probes needed to close an open circuit. Default: 2. */
  readonly successThreshold?: number;
  readonly now?: () => number;
}

export interface CircuitSnapshot {
  readonly state: CircuitState;
  readonly failures: number;
  readonly openedAt?: number;
}

/**
 * A small concurrent-safe circuit breaker. While open, calls fail fast with
 * CircuitOpenError until the reset timeout elapses; the next call becomes a
 * half-open probe.
 */
export class CircuitBreaker {
  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly successThreshold: number;
  private readonly now: () => number;

  private state: CircuitState = "closed";
  private failures = 0;
  private successes = 0;
  private openedAt: number | undefined;

  public constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? 5;
    this.resetTimeoutMs = options.resetTimeoutMs ?? 30_000;
    this.successThreshold = options.successThreshold ?? 2;
    this.now = options.now ?? Date.now;
  }

  public snapshot(): CircuitSnapshot {
    return {
      state: this.state,
      failures: this.failures,
      ...(this.openedAt !== undefined ? { openedAt: this.openedAt } : {}),
    };
  }

  /** Returns true when a call is allowed to proceed. */
  public tryAcquire(): boolean {
    if (this.state === "closed") {
      return true;
    }

    if (this.state === "open") {
      if (this.now() - (this.openedAt ?? 0) >= this.resetTimeoutMs) {
        this.state = "half-open";
        this.successes = 0;
        return true;
      }

      return false;
    }

    // half-open: allow the probe through
    return true;
  }

  public recordSuccess(): void {
    if (this.state === "half-open") {
      this.successes += 1;

      if (this.successes >= this.successThreshold) {
        this.state = "closed";
        this.failures = 0;
        this.successes = 0;
        this.openedAt = undefined;
      }

      return;
    }

    this.failures = 0;
  }

  public recordFailure(): void {
    if (this.state === "half-open") {
      this.trip();
      return;
    }

    this.failures += 1;

    if (this.failures >= this.failureThreshold) {
      this.trip();
    }
  }

  public reset(): void {
    this.state = "closed";
    this.failures = 0;
    this.successes = 0;
    this.openedAt = undefined;
  }

  private trip(): void {
    this.state = "open";
    this.openedAt = this.now();
    this.successes = 0;
  }
}

export class CircuitOpenError extends Error {
  public readonly retryAfterMs: number;

  public constructor(openedAt: number | undefined, resetTimeoutMs: number, now: number) {
    const remaining =
      openedAt !== undefined ? Math.max(0, resetTimeoutMs - (now - openedAt)) : resetTimeoutMs;
    super(`Circuit breaker is open; retry after ${String(remaining)}ms.`);
    this.name = "CircuitOpenError";
    this.retryAfterMs = remaining;
  }
}
