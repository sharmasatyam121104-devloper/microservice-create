import mongoose from "mongoose";
import {
  defaultSleep,
  type ConnectRetryOptions,
  type DatabaseAdapter,
  type DatabaseStatus,
} from "./types.js";
import { connectWithRetry } from "./retry.js";

const MONGOOSE_STATES: Record<number, DatabaseStatus["state"]> = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

/** Structural subset of the Mongoose connection used by the adapter. */
export interface MongooseConnectionLike {
  readonly readyState: number;
  readonly name?: string;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

export interface MongooseLike {
  readonly connection: MongooseConnectionLike;
  connect(uri: string, options?: Record<string, unknown>): Promise<unknown>;
  disconnect(): Promise<void>;
}

export interface MongodbAdapterOptions extends ConnectRetryOptions {
  readonly uri: string;
  /** Injectable for tests; defaults to the real mongoose instance. */
  readonly mongoose?: MongooseLike;
}

export class MongodbAdapter implements DatabaseAdapter {
  public readonly engine = "mongodb" as const;
  private readonly options: MongodbAdapterOptions;
  private readonly driver: MongooseLike;
  private state: DatabaseStatus["state"] = "disconnected";
  private message: string | undefined;
  private listenersRegistered = false;

  public constructor(options: MongodbAdapterOptions) {
    this.options = options;
    this.driver = options.mongoose ?? mongoose;
  }

  public async connect(): Promise<void> {
    this.state = "connecting";

    try {
      await connectWithRetry(
        async () => {
          this.registerListeners();
          await this.driver.connect(this.options.uri, {
            serverSelectionTimeoutMS: this.options.connectTimeoutMs ?? 5000,
            connectTimeoutMS: this.options.connectTimeoutMs ?? 5000,
          });
        },
        {
          engine: "MongoDB",
          maxRetries: this.options.maxRetries,
          logger: this.options.logger,
          sleep: this.options.sleep ?? defaultSleep,
        },
      );

      this.state = "connected";
      this.message = undefined;
      this.options.logger?.info({ database: this.driver.connection.name }, "Connected to MongoDB");
    } catch (error) {
      this.state = "error";
      this.message = error instanceof Error ? error.message : String(error);
      throw error;
    }
  }

  public async disconnect(): Promise<void> {
    if (this.driver.connection.readyState === 0) {
      this.state = "disconnected";
      return;
    }

    try {
      await this.driver.disconnect();
      this.state = "disconnected";
      this.message = undefined;
      this.options.logger?.info("Disconnected from MongoDB");
    } catch (error) {
      this.state = "error";
      this.message = error instanceof Error ? error.message : String(error);
      this.options.logger?.error({ err: error }, "MongoDB disconnection failed");
    }
  }

  public status(): DatabaseStatus {
    const liveState = MONGOOSE_STATES[this.driver.connection.readyState];

    if (this.state !== "error" && liveState !== undefined && liveState !== this.state) {
      this.state = liveState;
    }

    return {
      engine: this.engine,
      state: this.state,
      ...(this.message !== undefined ? { message: this.message } : {}),
    };
  }

  public isConnected(): boolean {
    return this.driver.connection.readyState === 1;
  }

  /** Exposes the underlying connection for services that need the native handle. */
  public get connection(): MongooseConnectionLike {
    return this.driver.connection;
  }

  private registerListeners(): void {
    if (this.listenersRegistered) {
      return;
    }

    this.listenersRegistered = true;
    const { logger } = this.options;

    this.driver.connection.on("error", (error: unknown) => {
      logger?.error({ err: error }, "MongoDB connection error");
    });

    this.driver.connection.on("disconnected", () => {
      logger?.warn("MongoDB disconnected");
    });
  }
}
