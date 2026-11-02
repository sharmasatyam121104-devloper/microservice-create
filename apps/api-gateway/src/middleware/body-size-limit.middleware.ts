import type { NextFunction, Request, Response } from "express";
import { BadRequestError, PayloadTooLargeError } from "@microservice-scapfold/errors";

export function bodySizeLimitMiddleware(limitInBytes: number) {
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
