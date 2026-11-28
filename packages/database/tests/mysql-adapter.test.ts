import { describe, expect, it, vi } from "vitest";
import type { QueryResult as MySqlQueryResult } from "mysql2/promise";
import { MysqlAdapter, type MysqlPoolLike } from "../src/mysql-adapter.js";

interface FakePool extends MysqlPoolLike {
  failFirstAttempts: number;
  attempts: number;
  ended: boolean;
  queries: string[];
}

function createFakePool(options: { failAttempts?: number; rows?: unknown[] } = {}): FakePool {
  const pool: FakePool = {
    failFirstAttempts: options.failAttempts ?? 0,
    attempts: 0,
    ended: false,
    queries: [],
    async query(sql: string): Promise<[MySqlQueryResult, unknown]> {
      pool.queries.push(sql);
      pool.attempts += 1;

      if (pool.attempts <= pool.failFirstAttempts) {
        throw new Error("connection refused");
      }

      if (sql === "SELECT 1") {
        return [[{ 1: 1 }], []];
      }

      return [options.rows ?? [{ id: 1, name: "Ada" }], []];
    },
    async end() {
      pool.ended = true;
    },
  };

  return pool;
}

describe("MysqlAdapter", () => {
  it("connects, runs queries, and disconnects", async () => {
    const pool = createFakePool({ rows: [{ id: 1, name: "Ada" }] });
    const adapter = new MysqlAdapter({
      uri: "mysql://localhost/test",
      poolFactory: () => pool,
    });

    await adapter.connect();

    expect(adapter.isConnected()).toBe(true);
    expect(adapter.status()).toEqual({ engine: "mysql", state: "connected" });

    const result = await adapter.query<{ id: number; name: string }>("SELECT * FROM users");
    expect(result.rows).toEqual([{ id: 1, name: "Ada" }]);
    expect(result.rowCount).toBe(1);

    await adapter.disconnect();

    expect(adapter.isConnected()).toBe(false);
    expect(pool.ended).toBe(true);
    expect(adapter.status().state).toBe("disconnected");
  });

  it("retries the connectivity probe before succeeding", async () => {
    const pool = createFakePool({ failAttempts: 2 });
    const adapter = new MysqlAdapter({
      uri: "mysql://localhost/test",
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
    const adapter = new MysqlAdapter({
      uri: "mysql://localhost/test",
      poolFactory: () => pool,
      maxRetries: 1,
      sleep: async () => undefined,
    });

    await expect(adapter.connect()).rejects.toThrow("Could not connect to MySQL after 2 attempts.");
    expect(adapter.status().state).toBe("error");
  });

  it("rejects queries while disconnected", async () => {
    const adapter = new MysqlAdapter({
      uri: "mysql://localhost/test",
      poolFactory: () => createFakePool(),
    });

    await expect(adapter.query("SELECT 1")).rejects.toThrow("not connected");
  });

  it("reports zero rows for write results without rows", async () => {
    const pool = createFakePool();
    (pool as unknown as { query: () => Promise<[MySqlQueryResult, unknown]> }).query = async (
      sql: string,
    ) => {
      pool.queries.push(sql);

      if (sql === "SELECT 1") {
        return [[{ 1: 1 }], []];
      }

      return [{ affectedRows: 3, insertId: 10 } as unknown as MySqlQueryResult, []];
    };

    const adapter = new MysqlAdapter({
      uri: "mysql://localhost/test",
      poolFactory: () => pool,
    });

    await adapter.connect();
    const result = await adapter.query("UPDATE users SET name = ?", ["Grace"]);

    expect(result.rowCount).toBe(3);
    expect(result.rows).toEqual([]);
    await adapter.disconnect();
  });

  it("logs lifecycle events when a logger is provided", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const adapter = new MysqlAdapter({
      uri: "mysql://localhost/test",
      poolFactory: () => createFakePool(),
      logger,
    });

    await adapter.connect();
    await adapter.disconnect();

    expect(logger.info).toHaveBeenCalledWith("Connected to MySQL");
    expect(logger.info).toHaveBeenCalledWith("Disconnected from MySQL");
  });
});
