import type { ErrorRequestHandler } from "express";
import { createErrorHandler } from "@microservice-scapfold/errors";
import type { Logger } from "@microservice-scapfold/logger";
import { env } from "../config/env.js";

export function errorMiddleware(logger: Logger): ErrorRequestHandler {
  return createErrorHandler({
    logger,
    isProduction: env.NODE_ENV === "production",
  });
}
