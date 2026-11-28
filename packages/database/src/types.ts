export type DatabaseEngine = "mongodb" | "postgres" | "mysql";

export type DatabaseState = "disconnected" | "connecting" | "connected" | "disconnecting" | "error";

export interface DatabaseStatus {
  readonly engine: DatabaseEngine;
  readonly state: DatabaseState;
  readonly message?: string;
}

export interface QueryResult<T = unknown> {
  readonly rows: T[];
  readonly rowCount: number;
}

/**
 * Minimal structural logger so adapters accept any Pino logger without a
 * hard dependency on the logger package.
 */
export interface DatabaseLogger {
  info(data: unknown, message?: string): void;
  warn(data: unknown, message?: string): void;
  error(data: unknown, message?: string): void;
}

export interface DatabaseAdapter {
  readonly engine: DatabaseEngine;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  status(): DatabaseStatus;
  isConnected(): boolean;
}

export interface SqlDatabaseAdapter extends DatabaseAdapter {
  query<T = unknown>(sql: string, params?: readonly unknown[]): Promise<QueryResult<T>>;
}

export interface ConnectRetryOptions {
  /** Additional attempts after the first failure. Default: 5. */
  readonly maxRetries?: number;
  /** Timeout for a single connection attempt in milliseconds. Default: 5000. */
  readonly connectTimeoutMs?: number;
  readonly logger?: DatabaseLogger;
  /** Injectable for deterministic tests. */
  readonly sleep?: (milliseconds: number) => Promise<void>;
}

export function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}
