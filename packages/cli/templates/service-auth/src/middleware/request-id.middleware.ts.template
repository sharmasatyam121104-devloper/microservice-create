import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const SAFE_ID_PATTERN = /^[a-zA-Z0-9._:-]{1,128}$/;

function readSafeHeader(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const trimmedValue = value.trim();

  if (!SAFE_ID_PATTERN.test(trimmedValue)) {
    return undefined;
  }

  return trimmedValue;
}

export function requestIdMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const incomingRequestId = readSafeHeader(request.header("x-request-id"));
  const requestId = incomingRequestId ?? randomUUID();
  const incomingCorrelationId = readSafeHeader(request.header("x-correlation-id"));
  const correlationId = incomingCorrelationId ?? requestId;

  request.requestId = requestId;
  request.correlationId = correlationId;

  response.setHeader("x-request-id", requestId);
  response.setHeader("x-correlation-id", correlationId);

  next();
}
