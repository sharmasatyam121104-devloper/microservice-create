import { describe, expect, it } from "vitest";
import { CircuitBreaker, CircuitOpenError } from "../src/circuit-breaker.js";

describe("CircuitBreaker", () => {
  it("starts closed and allows calls", () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3 });

    expect(breaker.snapshot().state).toBe("closed");
    expect(breaker.tryAcquire()).toBe(true);
  });

  it("opens after reaching the failure threshold", () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3 });

    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.tryAcquire()).toBe(true);

    breaker.recordFailure();
    expect(breaker.snapshot().state).toBe("open");
    expect(breaker.tryAcquire()).toBe(false);
  });

  it("resets the failure count on success while closed", () => {
    const breaker = new CircuitBreaker({ failureThreshold: 3 });

    breaker.recordFailure();
    breaker.recordFailure();
    breaker.recordSuccess();
    breaker.recordFailure();
    breaker.recordFailure();

    expect(breaker.snapshot().state).toBe("closed");
  });

  it("transitions to half-open after the reset timeout", () => {
    let now = 1_000_000;
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      resetTimeoutMs: 10_000,
      now: () => now,
    });

    breaker.recordFailure();
    expect(breaker.tryAcquire()).toBe(false);

    now += 9_999;
    expect(breaker.tryAcquire()).toBe(false);

    now += 2;
    expect(breaker.tryAcquire()).toBe(true);
    expect(breaker.snapshot().state).toBe("half-open");
  });

  it("closes after enough half-open successes", () => {
    let now = 0;
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      resetTimeoutMs: 10,
      successThreshold: 2,
      now: () => now,
    });

    breaker.recordFailure();
    now += 100;
    expect(breaker.tryAcquire()).toBe(true);

    breaker.recordSuccess();
    expect(breaker.snapshot().state).toBe("half-open");
    breaker.recordSuccess();

    expect(breaker.snapshot().state).toBe("closed");
    expect(breaker.tryAcquire()).toBe(true);
  });

  it("reopens immediately when a half-open probe fails", () => {
    let now = 0;
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      resetTimeoutMs: 10,
      now: () => now,
    });

    breaker.recordFailure();
    now += 100;
    expect(breaker.tryAcquire()).toBe(true);

    breaker.recordFailure();
    expect(breaker.snapshot().state).toBe("open");
    expect(breaker.tryAcquire()).toBe(false);
  });

  it("reset() returns the breaker to closed", () => {
    const breaker = new CircuitBreaker({ failureThreshold: 1 });
    breaker.recordFailure();
    expect(breaker.snapshot().state).toBe("open");

    breaker.reset();
    expect(breaker.snapshot().state).toBe("closed");
    expect(breaker.tryAcquire()).toBe(true);
  });
});

describe("CircuitOpenError", () => {
  it("reports the remaining time before a probe is allowed", () => {
    const error = new CircuitOpenError(1_000, 30_000, 11_000);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("CircuitOpenError");
    expect(error.retryAfterMs).toBe(20_000);
    expect(error.message).toContain("20000ms");
  });

  it("clamps the remaining time to zero", () => {
    const error = new CircuitOpenError(1_000, 30_000, 99_000);
    expect(error.retryAfterMs).toBe(0);
  });
});
