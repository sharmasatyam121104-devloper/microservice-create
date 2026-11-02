import type { ErrorRequestHandler, Request } from "express";
import type { Logger } from "pino";
import { ZodError } from "zod";
import type { ApiErrorResponse } from "@microservice-scapfold/shared-types";
import { isAppError } from "./errors.js";

export interface ErrorHandlerOptions {
  logger: Logger;
  isProduction: boolean;
}

interface NormalizedError {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getRequestId(request: Request): string {
  const requestWithId = request as Request & { requestId?: string };
  return requestWithId.requestId ?? "unknown";
}

function normalizeZodError(error: ZodError): NormalizedError {
  const details = error.issues.map((issue) => {
    const field = issue.path.map((part) => String(part)).join(".");

    return {
      field: field.length > 0 ? field : "body",
      message: issue.message,
      code: issue.code,
    };
  });

  return {
    statusCode: 400,
    code: "VALIDATION_ERROR",
    message: "Request validation failed.",
    details,
  };
}

function normalizeBodyParserError(error: unknown): NormalizedError | undefined {
  if (!isRecord(error)) {
    return undefined;
  }

  if (error.type === "entity.too.large") {
    return {
      statusCode: 413,
      code: "PAYLOAD_TOO_LARGE",
      message: "The request body is too large.",
    };
  }

  if (error.type === "entity.parse.failed") {
    return {
      statusCode: 400,
      code: "INVALID_JSON",
      message: "The request body contains invalid JSON.",
    };
  }

  return undefined;
}

function normalizeError(error: unknown, isProduction: boolean): NormalizedError {
  if (error instanceof ZodError) {
    return normalizeZodError(error);
  }

  const bodyParserError = normalizeBodyParserError(error);

  if (bodyParserError) {
    return bodyParserError;
  }

  if (error instanceof SyntaxError && isRecord(error) && "body" in error) {
    return {
      statusCode: 400,
      code: "INVALID_JSON",
      message: "The request body contains invalid JSON.",
    };
  }

  if (isAppError(error)) {
    return {
      statusCode: error.statusCode,
      code: error.code,
      message: error.message,
      details: error.details,
    };
  }

  const fallbackMessage =
    isProduction || !(error instanceof Error) ? "An unexpected error occurred." : error.message;

  return {
    statusCode: 500,
    code: "INTERNAL_SERVER_ERROR",
    message: fallbackMessage,
  };
}

export function createErrorHandler(options: ErrorHandlerOptions): ErrorRequestHandler {
  return (error, request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }

    const requestId = getRequestId(request);
    const normalizedError = normalizeError(error, options.isProduction);
    const logContext = {
      err: error,
      requestId,
      method: request.method,
      url: request.originalUrl,
      statusCode: normalizedError.statusCode,
    };

    if (normalizedError.statusCode >= 500) {
      options.logger.error(logContext, "Request failed");
    } else {
      options.logger.warn(logContext, "Request rejected");
    }

    const responseBody: ApiErrorResponse = {
      error: {
        code: normalizedError.code,
        message: normalizedError.message,
        requestId,
      },
    };

    if (normalizedError.details !== undefined) {
      responseBody.error.details = normalizedError.details;
    }

    response.status(normalizedError.statusCode).json(responseBody);
  };
}
