import { Pool, type PoolClient, type PoolConfig, type QueryResult as PgQueryResult } from "pg";
import {
  defaultSleep,
  type ConnectRetryOptions,
  type QueryResult,
  type SqlDatabaseAdapter,
  type DatabaseStatus,
} from "./types.js";
import { connectWithRetry } from "./retry.js";

/** Structural subset of the pg Pool used by the adapter. */
export interface PgPoolLike {
  query(text: string, values?: readonly unknown[]): Promise<PgQueryResult>;
  connect(): Promise<PoolClient>;
  end(): Promise<void>;
}

export type PgPoolFactory = (config: PoolConfig) => PgPoolLike;

export interface PostgresAdapterOptions extends ConnectRetryOptions {
  readonly connectionString: string;
  readonly maxPoolSize?: number;
  /** Injectable for tests; defaults to `pg.Pool`. */
  readonly poolFactory?: PgPoolFactory;
}

export class PostgresAdapter implements SqlDatabaseAdapter {
  public readonly engine = "postgres" as const;
  private readonly options: PostgresAdapterOptions;
  private pool: PgPoolLike | undefined;
  private state: DatabaseStatus["state"] = "disconnected";
  private message: string | undefined;

  public constructor(options: PostgresAdapterOptions) {
    this.options = options;
  }

  public async connect(): Promise<void> {
    if (this.pool !== undefined && this.state === "connected") {
      return;
    }

    this.state = "connecting";
    const createPool =
      this.options.poolFactory ?? ((config: PoolConfig) => new Pool(config) as PgPoolLike);

    try {
      await connectWithRetry(
        async () => {
          if (this.pool === undefined) {
            this.pool = createPool({
              connectionString: this.options.connectionString,
              connectionTimeoutMillis: this.options.connectTimeoutMs ?? 5000,
              ...(this.options.maxPoolSize !== undefined ? { max: this.options.maxPoolSize } : {}),
            });
          }

          await this.pool.query("SELECT 1");
        },
        {
          engine: "PostgreSQL",
          maxRetries: this.options.maxRetries,
          logger: this.options.logger,
          sleep: this.options.sleep ?? defaultSleep,
        },
      );

      this.state = "connected";
      this.message = undefined;
      this.options.logger?.info("Connected to PostgreSQL");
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
      this.options.logger?.info("Disconnected from PostgreSQL");
    } catch (error) {
      this.state = "error";
      this.message = error instanceof Error ? error.message : String(error);
      this.options.logger?.error({ err: error }, "PostgreSQL disconnection failed");
    } finally {
      this.pool = undefined;
    }
  }

  public async query<T = unknown>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<QueryResult<T>> {
    if (this.pool === undefined || this.state !== "connected") {
      throw new Error("PostgreSQL adapter is not connected.");
    }

    const result = await this.pool.query(sql, params);

    return {
      rows: result.rows as T[],
      rowCount: result.rowCount ?? result.rows.length,
    };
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
