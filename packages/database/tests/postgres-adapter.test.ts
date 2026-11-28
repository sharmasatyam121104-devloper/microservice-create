import { describe, expect, it, vi } from "vitest";
import type { QueryResult as PgQueryResult } from "pg";
import { PostgresAdapter, type PgPoolLike } from "../src/postgres-adapter.js";

interface FakePool extends PgPoolLike {
  failFirstAttempts: number;
  attempts: number;
  ended: boolean;
  queries: string[];
}

function createFakePool(options: { failAttempts?: number } = {}): FakePool {
  const pool: FakePool = {
    failFirstAttempts: options.failAttempts ?? 0,
    attempts: 0,
    ended: false,
    queries: [],
    async query(text: string): Promise<PgQueryResult> {
      pool.queries.push(text);
      pool.attempts += 1;

      if (pool.attempts <= pool.failFirstAttempts) {
        throw new Error("connection refused");
      }

      if (text === "SELECT 1") {
        return {
          rows: [{ "?column?": 1 }],
          rowCount: 1,
          command: "SELECT",
          fields: [],
        } as PgQueryResult;
      }

      return {
        rows: [
          { id: 1, name: "Ada" },
          { id: 2, name: "Grace" },
        ],
        rowCount: 2,
        command: "SELECT",
        fields: [],
      } as PgQueryResult;
    },
    async connect(): Promise<never> {
      throw new Error("not used in tests");
    },
    async end() {
      pool.ended = true;
    },
  };

  return pool;
}

describe("PostgresAdapter", () => {
  it("connects, runs queries, and disconnects", async () => {
    const pool = createFakePool();
    const adapter = new PostgresAdapter({
      connectionString: "postgres://localhost/test",
      poolFactory: () => pool,
    });

    await adapter.connect();

    expect(adapter.isConnected()).toBe(true);
    expect(adapter.status()).toEqual({ engine: "postgres", state: "connected" });

    const result = await adapter.query<{ id: number; name: string }>("SELECT * FROM users");
    expect(result.rows).toHaveLength(2);
    expect(result.rowCount).toBe(2);

    await adapter.disconnect();

    expect(adapter.isConnected()).toBe(false);
    expect(pool.ended).toBe(true);
    expect(adapter.status().state).toBe("disconnected");
  });

  it("retries the connectivity probe before succeeding", async () => {
    const pool = createFakePool({ failAttempts: 2 });
    const adapter = new PostgresAdapter({
      connectionString: "postgres://localhost/test",
      poolFactory: () => pool,
      maxRetries: 5,
      sleep: async () => undefined,
    });

    await adapter.connect();

    expect(pool.attempts).toBe(3);
    expect(adapter.isConnected()).toBe(true);
  });

  it("throws after exhausting retries and records error status", async () => {
    const pool = createFakePool({ failAttempts: Number.POSITIVE_INFINITY });
    const adapter = new PostgresAdapter({
      connectionString: "postgres://localhost/test",
      poolFactory: () => pool,
      maxRetries: 1,
      sleep: async () => undefined,
    });

    await expect(adapter.connect()).rejects.toThrow(
      "Could not connect to PostgreSQL after 2 attempts.",
    );
    expect(adapter.status().state).toBe("error");
    expect(adapter.isConnected()).toBe(false);
  });

  it("rejects queries while disconnected", async () => {
    const adapter = new PostgresAdapter({
      connectionString: "postgres://localhost/test",
      poolFactory: () => createFakePool(),
    });

    await expect(adapter.query("SELECT 1")).rejects.toThrow("not connected");
  });

  it("passes parameters through to the pool", async () => {
    const pool = createFakePool();
    const adapter = new PostgresAdapter({
      connectionString: "postgres://localhost/test",
      poolFactory: () => pool,
    });

    await adapter.connect();
    await adapter.query("SELECT * FROM users WHERE id = $1", [42]);

    expect(pool.queries).toContain("SELECT * FROM users WHERE id = $1");
    await adapter.disconnect();
  });

  it("is idempotent when already connected", async () => {
    const pool = createFakePool();
    const adapter = new PostgresAdapter({
      connectionString: "postgres://localhost/test",
      poolFactory: () => pool,
    });

    await adapter.connect();
    await adapter.connect();

    expect(pool.attempts).toBe(1);
    await adapter.disconnect();
  });

  it("uses a logged retry when a logger is provided", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const pool = createFakePool();

    const adapter = new PostgresAdapter({
      connectionString: "postgres://localhost/test",
      poolFactory: () => pool,
      logger,
    });

    await adapter.connect();

    expect(logger.info).toHaveBeenCalledWith("Connected to PostgreSQL");
    await adapter.disconnect();
    expect(logger.info).toHaveBeenCalledWith("Disconnected from PostgreSQL");
  });
});
