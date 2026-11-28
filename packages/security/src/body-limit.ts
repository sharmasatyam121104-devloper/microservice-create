import type { NextFunction, Request, Response } from "express";
import { BadRequestError, PayloadTooLargeError } from "@microservice-scapfold/errors";

/**
 * Rejects requests whose Content-Length header exceeds the given byte limit
 * before any body parsing happens. Requests without Content-Length (GET,
 * chunked uploads) pass through — pair with express.json({ limit }) to cap
 * streamed bodies as well.
 */
export function createBodySizeLimit(limitInBytes: number) {
  if (!Number.isFinite(limitInBytes) || limitInBytes <= 0) {
    throw new Error("limitInBytes must be a positive number.");
  }

  return function bodySizeLimit(request: Request, _response: Response, next: NextFunction): void {
    const contentLengthHeader = request.header("content-length");

    if (!contentLengthHeader) {
      next();
      return;
    }

    const contentLength = Number(contentLengthHeader);

    if (!Number.isFinite(contentLength) || contentLength < 0) {
      next(new BadRequestError("The Content-Length header is invalid."));
      return;
    }

    if (contentLength > limitInBytes) {
      next(new PayloadTooLargeError());
      return;
    }

    next();
  };
}
