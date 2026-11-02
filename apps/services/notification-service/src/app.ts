import cors from "cors";
import express, { type Request, type Response } from "express";
import helmet from "helmet";
import { createHttpLogger, createLogger, type Logger } from "@microservice-scapfold/logger";
import type { HealthResponse } from "@microservice-scapfold/shared-types";
import { getDatabaseStatus, isDatabaseReady } from "./config/database.js";
import { env } from "./config/env.js";
import { errorMiddleware } from "./middleware/error.middleware.js";
import { notFoundMiddleware } from "./middleware/not-found.middleware.js";
import { requestIdMiddleware } from "./middleware/request-id.middleware.js";
import { apiRouter } from "./routes/index.js";

export function createApp(): { app: express.Express; logger: Logger } {
  const logger = createLogger({
    serviceName: env.serviceName,
    level: env.LOG_LEVEL,
    environment: env.NODE_ENV,
    logToFile: env.logToFile,
    logDirectory: env.logDirectory,
  });

  const app = express();

  app.disable("x-powered-by");
  app.use(requestIdMiddleware);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins.includes("*") ? "*" : env.corsOrigins,
      credentials: false,
    }),
  );
  app.use(express.json({ limit: env.REQUEST_BODY_LIMIT }));

  app.get("/health", (_request: Request, response: Response) => {
    const health: HealthResponse = {
      status: "ok",
      service: env.serviceName,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };

    response.status(200).json(health);
  });

  app.get("/ready", (_request: Request, response: Response) => {
    const databaseReady = isDatabaseReady();
    const readiness: HealthResponse = {
      status: databaseReady ? "ok" : "degraded",
      service: env.serviceName,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: getDatabaseStatus(),
    };

    response.status(databaseReady ? 200 : 503).json(readiness);
  });

  app.use(apiRouter);
  app.use(notFoundMiddleware);
  app.use(errorMiddleware(logger));

  return { app, logger };
}
