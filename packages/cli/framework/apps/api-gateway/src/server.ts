import type { Server } from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";

const { app, logger } = createApp();

let server: Server | undefined;
let isShuttingDown = false;

function startServer(): void {
  server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, "API Gateway started");
  });

  server.requestTimeout = env.REQUEST_TIMEOUT_MS;
  server.headersTimeout = env.REQUEST_TIMEOUT_MS + 5000;

  server.on("error", (error) => {
    logger.fatal({ err: error }, "API Gateway server error");
  });
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  logger.info({ signal }, "API Gateway is shutting down");

  const forceExitTimer = setTimeout(() => {
    logger.error("API Gateway did not stop in time. Forcing exit.");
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

    logger.info("API Gateway stopped");
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "API Gateway shutdown failed");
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

startServer();
