import { describe, expect, it, vi } from "vitest";
import {
  computeBackoffMs,
  isIdempotentMethod,
  isRetryableStatus,
  resolveRetryPolicy,
} from "../src/retry.js";

describe("isRetryableStatus", () => {
  it("marks transient server and throttling statuses as retryable", () => {
    for (const status of [408, 425, 429, 500, 502, 503, 504]) {
      expect(isRetryableStatus(status)).toBe(true);
    }
  });

  it("does not retry client errors or success statuses", () => {
    for (const status of [200, 201, 204, 400, 401, 403, 404, 409, 422]) {
      expect(isRetryableStatus(status)).toBe(false);
    }
  });
});

describe("isIdempotentMethod", () => {
  it("treats GET, HEAD, and OPTIONS as idempotent", () => {
    expect(isIdempotentMethod("GET")).toBe(true);
    expect(isIdempotentMethod("head")).toBe(true);
    expect(isIdempotentMethod("OPTIONS")).toBe(true);
  });

  it("treats mutating methods as non-idempotent", () => {
    expect(isIdempotentMethod("POST")).toBe(false);
    expect(isIdempotentMethod("PUT")).toBe(false);
    expect(isIdempotentMethod("PATCH")).toBe(false);
    expect(isIdempotentMethod("DELETE")).toBe(false);
  });
});

describe("computeBackoffMs", () => {
  it("grows exponentially without jitter when jitter is disabled", () => {
    expect(computeBackoffMs(1, 100, 2000, false)).toBe(100);
    expect(computeBackoffMs(2, 100, 2000, false)).toBe(200);
    expect(computeBackoffMs(3, 100, 2000, false)).toBe(400);
  });

  it("caps at maxDelayMs", () => {
    expect(computeBackoffMs(10, 100, 2000, false)).toBe(2000);
  });

  it("applies full jitter within the exponential bound", () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const delay = computeBackoffMs(attempt, 100, 2000, true);
      const bound = Math.min(100 * 2 ** (attempt - 1), 2000);

      expect(delay).toBeGreaterThanOrEqual(0);
      expect(delay).toBeLessThan(bound);
    }
  });
});

describe("resolveRetryPolicy", () => {
  it("applies defaults", () => {
    const policy = resolveRetryPolicy();

    expect(policy.maxAttempts).toBe(3);
    expect(policy.baseDelayMs).toBe(100);
    expect(policy.maxDelayMs).toBe(2000);
    expect(typeof policy.sleep).toBe("function");
  });

  it("never allows fewer than one attempt", () => {
    expect(resolveRetryPolicy({ maxAttempts: 0 }).maxAttempts).toBe(1);
  });

  it("keeps injected sleep functions", () => {
    const sleep = vi.fn();
    expect(resolveRetryPolicy({ sleep }).sleep).toBe(sleep);
  });
});
