import type { Server } from "node:http";
import { createApp } from "./app.js";
import { connectToDatabase, disconnectFromDatabase } from "./config/database.js";
import { env } from "./config/env.js";

const { app, logger } = createApp();

let server: Server | undefined;
let isShuttingDown = false;

async function startServer(): Promise<void> {
  try {
    await connectToDatabase({
      uri: env.MONGODB_URI,
      logger,
      connectTimeoutMs: env.MONGODB_CONNECT_TIMEOUT_MS,
      maxRetries: env.MONGODB_MAX_RETRIES,
    });

    server = app.listen(env.PORT, () => {
      logger.info({ port: env.PORT }, "notification-service started");
    });

    server.requestTimeout = env.REQUEST_TIMEOUT_MS;
    server.headersTimeout = env.REQUEST_TIMEOUT_MS + 5000;

    server.on("error", (error) => {
      logger.fatal({ err: error }, "notification-service server error");
    });
  } catch (error) {
    logger.fatal({ err: error }, "notification-service failed to start");
    process.exit(1);
  }
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  logger.info({ signal }, "notification-service is shutting down");

  const forceExitTimer = setTimeout(() => {
    logger.error("notification-service did not stop in time. Forcing exit.");
    process.exit(1);
  }, 10000);

  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });
    }

    await disconnectFromDatabase(logger);
    logger.info("notification-service stopped");
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "notification-service shutdown failed");
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection");
});

process.on("uncaughtException", (error) => {
  logger.fatal({ err: error }, "Uncaught exception");
  void shutdown("uncaughtException");
});

void startServer();
