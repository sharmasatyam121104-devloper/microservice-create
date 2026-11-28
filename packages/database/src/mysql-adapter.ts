import { createPool, type PoolOptions, type QueryResult as MySqlQueryResult } from "mysql2/promise";
import {
  defaultSleep,
  type ConnectRetryOptions,
  type QueryResult,
  type SqlDatabaseAdapter,
  type DatabaseStatus,
} from "./types.js";
import { connectWithRetry } from "./retry.js";

/** Structural subset of the mysql2 promise pool used by the adapter. */
export interface MysqlPoolLike {
  query(sql: string, values?: readonly unknown[]): Promise<[MySqlQueryResult, unknown]>;
  end(): Promise<void>;
}

export type MysqlPoolFactory = (options: PoolOptions) => MysqlPoolLike;

export interface MysqlAdapterOptions extends ConnectRetryOptions {
  readonly uri: string;
  readonly maxPoolSize?: number;
  /** Injectable for tests; defaults to `mysql2/promise.createPool`. */
  readonly poolFactory?: MysqlPoolFactory;
}

function toQueryResult<T>(result: MySqlQueryResult): QueryResult<T> {
  if (Array.isArray(result)) {
    return { rows: result as T[], rowCount: result.length };
  }

  const affected = (result as { affectedRows?: number; rowCount?: number }).affectedRows;
  const rows = (result as { rows?: T[] }).rows;

  return {
    rows: Array.isArray(rows) ? rows : [],
    rowCount: typeof affected === "number" ? affected : 0,
  };
}

export class MysqlAdapter implements SqlDatabaseAdapter {
  public readonly engine = "mysql" as const;
  private readonly options: MysqlAdapterOptions;
  private pool: MysqlPoolLike | undefined;
  private state: DatabaseStatus["state"] = "disconnected";
  private message: string | undefined;

  public constructor(options: MysqlAdapterOptions) {
    this.options = options;
  }

  public async connect(): Promise<void> {
    if (this.pool !== undefined && this.state === "connected") {
      return;
    }

    this.state = "connecting";
    const createMysqlPool =
      this.options.poolFactory ?? ((opts: PoolOptions) => createPool(opts) as MysqlPoolLike);

    try {
      await connectWithRetry(
        async () => {
          if (this.pool === undefined) {
            this.pool = createMysqlPool({
              uri: this.options.uri,
              connectionLimit: this.options.maxPoolSize ?? 10,
              connectTimeout: this.options.connectTimeoutMs ?? 5000,
            });
          }

          await this.pool.query("SELECT 1");
        },
        {
          engine: "MySQL",
          maxRetries: this.options.maxRetries,
          logger: this.options.logger,
          sleep: this.options.sleep ?? defaultSleep,
        },
      );

      this.state = "connected";
      this.message = undefined;
      this.options.logger?.info("Connected to MySQL");
    } catch (error) {
      this.state = "error";
      this.message = error instanceof Error ? error.message : String(error);
      await this.destroyPool();
      throw error;
    }
  }

  public async disconnect(): Promise<void> {
    if (this.pool === undefined) {
      this.state = "disconnected";
      return;
    }

    try {
      await this.pool.end();
      this.state = "disconnected";
      this.message = undefined;
      this.options.logger?.info("Disconnected from MySQL");
    } catch (error) {
      this.state = "error";
      this.message = error instanceof Error ? error.message : String(error);
      this.options.logger?.error({ err: error }, "MySQL disconnection failed");
    } finally {
      this.pool = undefined;
    }
  }

  public async query<T = unknown>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<QueryResult<T>> {
    if (this.pool === undefined || this.state !== "connected") {
      throw new Error("MySQL adapter is not connected.");
    }

    const [result] = await this.pool.query(sql, params);
    return toQueryResult<T>(result);
  }

  public status(): DatabaseStatus {
    return {
      engine: this.engine,
      state: this.state,
      ...(this.message !== undefined ? { message: this.message } : {}),
    };
  }

  public isConnected(): boolean {
    return this.state === "connected" && this.pool !== undefined;
  }

  private async destroyPool(): Promise<void> {
    const pool = this.pool;
    this.pool = undefined;

    if (pool === undefined) {
      return;
    }

    try {
      await pool.end();
    } catch {
      // Best effort cleanup after a failed connect.
    }
  }
}
