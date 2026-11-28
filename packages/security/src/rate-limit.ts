import type { Request } from "express";
import { TooManyRequestsError } from "@microservice-scapfold/errors";
import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";

export interface RateLimiterOptions {
  /** Rolling window in milliseconds. Default: 60_000 (1 minute). */
  readonly windowMs?: number;
  /** Maximum requests per window per key. Default: 100. */
  readonly limit?: number;
  /**
   * Request paths exempt from rate limiting (exact match or prefix).
   * Default: ["/health", "/ready"] so probes are never throttled.
   */
  readonly skipPaths?: readonly string[];
  /** Custom key (for example per user id instead of per IP). */
  readonly keyGenerator?: (request: Request) => string;
}

const DEFAULT_SKIP_PATHS: readonly string[] = ["/health", "/ready"];

function isSkipped(path: string, skipPaths: readonly string[]): boolean {
  return skipPaths.some((skipPath) => path === skipPath || path.startsWith(`${skipPath}/`));
}

/**
 * Creates an Express rate limiter that emits RFC 9700 draft standard headers
 * and reports violations through the shared TooManyRequestsError so the
 * global error handler formats a consistent JSON body.
 */
export function createRateLimiter(options: RateLimiterOptions = {}): RateLimitRequestHandler {
  const skipPaths = options.skipPaths ?? DEFAULT_SKIP_PATHS;

  return rateLimit({
    windowMs: options.windowMs ?? 60_000,
    limit: options.limit ?? 100,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (request) => isSkipped(request.path, skipPaths),
    ...(options.keyGenerator !== undefined ? { keyGenerator: options.keyGenerator } : {}),
    handler(_request, _response, next) {
      next(new TooManyRequestsError());
    },
  });
}
