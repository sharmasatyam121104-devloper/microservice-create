import cors from "cors";
import express, { type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { TooManyRequestsError } from "@microservice-create/errors";
import { createHttpLogger, createLogger, type Logger } from "@microservice-create/logger";
import type {
  GatewayReadinessResponse,
  HealthResponse,
  ReadinessDependency,
} from "@microservice-create/shared-types";
import { env } from "./config/env.js";
import { bodySizeLimitMiddleware } from "./middleware/body-size-limit.middleware.js";
import { errorMiddleware } from "./middleware/error.middleware.js";
import { notFoundMiddleware } from "./middleware/not-found.middleware.js";
import { requestIdMiddleware } from "./middleware/request-id.middleware.js";
import { registerGatewayRoutes } from "./routes/index.js";

async function checkDependency(
  name: string,
  baseUrl: string,
  logger: Logger,
): Promise<ReadinessDependency> {
  try {
    const response = await fetch(`${baseUrl}/ready`, {
      signal: AbortSignal.timeout(2000),
    });

    if (!response.ok) {
      logger.warn({ dependency: name, statusCode: response.status }, "Dependency is not healthy");
      return { name, status: "down", statusCode: response.status };
    }

    return { name, status: "up", statusCode: response.status };
  } catch (error) {
    logger.warn({ err: error, dependency: name }, "Dependency health check failed");
    return { name, status: "down" };
  }
}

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
  app.set("trust proxy", env.trustProxy ? 1 : false);

  app.use(requestIdMiddleware);
  app.use(createHttpLogger(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigins.includes("*") ? "*" : env.corsOrigins,
      credentials: false,
    }),
  );
  app.use(bodySizeLimitMiddleware(env.bodyLimitBytes));

  app.get("/health", (_request: Request, response: Response) => {
    const health: HealthResponse = {
      status: "ok",
      service: env.serviceName,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: "not-configured",
      redis: "not-configured",
    };

    response.status(200).json(health);
  });

  app.get("/ready", async (_request: Request, response: Response) => {
    const dependencyChecks = await Promise.all(
      env.serviceRoutes.map((route) => checkDependency(route.name, route.target, logger)),
    );
    const isReady = dependencyChecks.every((dependency) => dependency.status === "up");

    const readiness: GatewayReadinessResponse = {
      status: isReady ? "ok" : "degraded",
      service: env.serviceName,
      timestamp: new Date().toISOString(),
      dependencies: dependencyChecks,
    };

    response.status(isReady ? 200 : 503).json(readiness);
  });

  const apiRateLimiter = rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler(_request, _response, next) {
      next(new TooManyRequestsError());
    },
  });

  app.use("/api", apiRateLimiter);

  registerGatewayRoutes(app, logger);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware(logger));

  return { app, logger };
}
