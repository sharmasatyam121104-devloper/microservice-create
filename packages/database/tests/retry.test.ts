import { describe, expect, it, vi } from "vitest";
import { connectWithRetry } from "../src/retry.js";

describe("connectWithRetry", () => {
  it("resolves when the first attempt succeeds", async () => {
    const operation = vi.fn().mockResolvedValue(undefined);

    await connectWithRetry(operation, { engine: "Test", sleep: async () => undefined });

    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("retries with exponential backoff and eventually succeeds", async () => {
    const sleeps: number[] = [];
    let attempts = 0;
    const operation = vi.fn().mockImplementation(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new Error("not yet");
      }
    });

    await connectWithRetry(operation, {
      engine: "Test",
      maxRetries: 5,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    expect(operation).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([1000, 2000]);
  });

  it("throws after exhausting all attempts", async () => {
    const operation = vi.fn().mockRejectedValue(new Error("boom"));

    await expect(
      connectWithRetry(operation, { engine: "Test", maxRetries: 2, sleep: async () => undefined }),
    ).rejects.toThrow("Could not connect to Test after 3 attempts.");

    expect(operation).toHaveBeenCalledTimes(3);
  });

  it("caps the backoff delay at 8 seconds", async () => {
    const sleeps: number[] = [];
    const operation = vi.fn().mockRejectedValue(new Error("nope"));

    await expect(
      connectWithRetry(operation, {
        engine: "Test",
        maxRetries: 5,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }),
    ).rejects.toThrow();

    expect(sleeps).toEqual([1000, 2000, 4000, 8000, 8000]);
  });

  it("logs each attempt when a logger is provided", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const operation = vi.fn().mockResolvedValue(undefined);

    await connectWithRetry(operation, { engine: "Test", logger });

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
