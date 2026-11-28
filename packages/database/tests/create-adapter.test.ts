import { describe, expect, it } from "vitest";
import { createDatabaseAdapter } from "../src/create-adapter.js";
import { MongodbAdapter } from "../src/mongodb-adapter.js";
import { PostgresAdapter } from "../src/postgres-adapter.js";
import { MysqlAdapter } from "../src/mysql-adapter.js";

describe("createDatabaseAdapter", () => {
  it("creates a mongodb adapter", () => {
    const adapter = createDatabaseAdapter({
      engine: "mongodb",
      uri: "mongodb://localhost/test",
      mongoose: {
        connection: { readyState: 0, on: () => undefined },
        connect: async () => undefined,
        disconnect: async () => undefined,
      },
    });

    expect(adapter).toBeInstanceOf(MongodbAdapter);
    expect(adapter.engine).toBe("mongodb");
    expect(adapter.status()).toEqual({ engine: "mongodb", state: "disconnected" });
  });

  it("creates a postgres adapter", () => {
    const adapter = createDatabaseAdapter({
      engine: "postgres",
      connectionString: "postgres://localhost/test",
      poolFactory: () => ({
        query: async () => ({ rows: [], rowCount: 0 }) as never,
        connect: async () => ({ release: () => undefined }) as never,
        end: async () => undefined,
      }),
    });

    expect(adapter).toBeInstanceOf(PostgresAdapter);
    expect(adapter.engine).toBe("postgres");
  });

  it("creates a mysql adapter", () => {
    const adapter = createDatabaseAdapter({
      engine: "mysql",
      uri: "mysql://localhost/test",
      poolFactory: () => ({
        query: async () => [[] as never, []],
        end: async () => undefined,
      }),
    });

    expect(adapter).toBeInstanceOf(MysqlAdapter);
    expect(adapter.engine).toBe("mysql");
  });
});
