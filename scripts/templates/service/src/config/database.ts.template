import mongoose from "mongoose";
import type { Logger } from "@microservice-scapfold/logger";

const DATABASE_STATES: Record<number, string> = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

export interface ConnectDatabaseOptions {
  uri: string;
  logger: Logger;
  connectTimeoutMs: number;
  maxRetries: number;
}

export function getDatabaseStatus(): string {
  return DATABASE_STATES[mongoose.connection.readyState] ?? "unknown";
}

export function isDatabaseReady(): boolean {
  return mongoose.connection.readyState === 1;
}

export async function connectToDatabase(options: ConnectDatabaseOptions): Promise<void> {
  mongoose.connection.on("error", (error) => {
    options.logger.error({ err: error }, "MongoDB connection error");
  });

  mongoose.connection.on("disconnected", () => {
    options.logger.warn("MongoDB disconnected");
  });

  const totalAttempts = options.maxRetries + 1;

  for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
    try {
      options.logger.info({ attempt, totalAttempts }, "Connecting to MongoDB");

      await mongoose.connect(options.uri, {
        serverSelectionTimeoutMS: options.connectTimeoutMs,
        connectTimeoutMS: options.connectTimeoutMs,
      });

      options.logger.info({ database: mongoose.connection.name }, "Connected to MongoDB");
      return;
    } catch (error) {
      options.logger.warn(
        { err: error, attempt, totalAttempts },
        "MongoDB connection attempt failed",
      );

      if (attempt === totalAttempts) {
        throw new Error(`Could not connect to MongoDB after ${totalAttempts} attempts.`, {
          cause: error,
        });
      }

      const delayMs = Math.min(1000 * 2 ** (attempt - 1), 8000);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

export async function disconnectFromDatabase(logger: Logger): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  try {
    await mongoose.disconnect();
    logger.info("Disconnected from MongoDB");
  } catch (error) {
    logger.error({ err: error }, "MongoDB disconnection failed");
  }
}
