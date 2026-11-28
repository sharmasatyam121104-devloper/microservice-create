import type { DatabaseAdapter } from "./types.js";
import { MongodbAdapter, type MongodbAdapterOptions } from "./mongodb-adapter.js";
import { PostgresAdapter, type PostgresAdapterOptions } from "./postgres-adapter.js";
import { MysqlAdapter, type MysqlAdapterOptions } from "./mysql-adapter.js";

export type CreateDatabaseAdapterOptions =
  | ({ readonly engine: "mongodb" } & MongodbAdapterOptions)
  | ({ readonly engine: "postgres" } & PostgresAdapterOptions)
  | ({ readonly engine: "mysql" } & MysqlAdapterOptions);

/**
 * Creates the adapter for the requested engine. The caller owns the returned
 * adapter and must call `connect()` / `disconnect()` explicitly.
 */
export function createDatabaseAdapter(options: CreateDatabaseAdapterOptions): DatabaseAdapter {
  switch (options.engine) {
    case "mongodb":
      return new MongodbAdapter(options);
    case "postgres":
      return new PostgresAdapter(options);
    case "mysql":
      return new MysqlAdapter(options);
    default: {
      const exhaustive: never = options;
      throw new Error(`Unsupported database engine: ${JSON.stringify(exhaustive)}.`);
    }
  }
}
