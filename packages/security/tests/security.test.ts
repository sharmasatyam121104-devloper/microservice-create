import { createErrorHandler } from "@microservice-scapfold/errors";
import type { ApiErrorResponse } from "@microservice-scapfold/shared-types";
import type { NextFunction, Request, Response } from "express";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createBodySizeLimit, createRateLimiter } from "../src/index.js";

const silentLogger = {
  error: () => undefined,
  warn: () => undefined,
  fatal: () => undefined,
  info: () => undefined,
  debug: () => undefined,
  trace: () => undefined,
} as never;

function buildApp(options: {
  rateLimit?: ReturnType<typeof createRateLimiter>;
  bodyLimit?: number;
}): express.Express {
  const app = express();

  if (options.bodyLimit !== undefined) {
    app.use(createBodySizeLimit(options.bodyLimit));
  }

  app.use(express.json({ limit: "1mb" }));

  if (options.rateLimit !== undefined) {
    app.use(options.rateLimit);
  }

  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/echo", (_request, response) => {
    response.status(200).json({ ok: true });
  });

  app.post("/echo", (request, response) => {
    response.status(201).json({ received: request.body });
  });

  app.use((request, _response, next) => {
    next(new Error(`unhandled ${request.method} ${request.path}`));
  });

  app.use(createErrorHandler({ logger: silentLogger, isProduction: false }));

  return app;
}

describe("createRateLimiter", () => {
  it("allows requests under the limit and sets standard headers", async () => {
    const app = buildApp({ rateLimit: createRateLimiter({ limit: 5, windowMs: 60_000 }) });

    const response = await request(app).get("/echo").expect(200);

    const headerNames = Object.keys(response.headers);
    expect(headerNames.some((name) => name.startsWith("ratelimit"))).toBe(true);
  });

  it("returns a structured 429 after the limit is exceeded", async () => {
    const app = buildApp({ rateLimit: createRateLimiter({ limit: 2, windowMs: 60_000 }) });

    await request(app).get("/echo").expect(200);
    await request(app).get("/echo").expect(200);

    const response = await request(app).get("/echo").expect(429);

    const body = response.body as ApiErrorResponse;
    expect(body.error.code).toBe("TOO_MANY_REQUESTS");
    expect(body.error.message).toContain("Too many requests");
    expect(body.error.requestId).toBeTruthy();
  });

  it("never throttles health and readiness probes", async () => {
    const app = buildApp({ rateLimit: createRateLimiter({ limit: 2, windowMs: 60_000 }) });

    for (let i = 0; i < 10; i += 1) {
      await request(app).get("/health").expect(200);
    }
  });

  it("supports custom skip paths", async () => {
    const app = buildApp({
      rateLimit: createRateLimiter({ limit: 1, windowMs: 60_000, skipPaths: ["/echo"] }),
    });

    // /echo is exempt: many requests always succeed.
    for (let i = 0; i < 5; i += 1) {
      await request(app).get("/echo").expect(200);
    }

    // /health is no longer exempt: first passes, second is throttled.
    await request(app).get("/health").expect(200);
    await request(app).get("/health").expect(429);
  });

  it("uses a custom key generator when provided", async () => {
    let keyed = 0;
    const app = buildApp({
      rateLimit: createRateLimiter({
        limit: 2,
        windowMs: 60_000,
        keyGenerator: () => {
          keyed += 1;
          return "shared-key";
        },
      }),
    });

    await request(app).get("/echo").expect(200);
    await request(app).get("/echo").expect(200);
    await request(app).get("/echo").expect(429);

    expect(keyed).toBeGreaterThan(0);
  });
});

describe("createBodySizeLimit", () => {
  it("rejects a positive-limit construction error", () => {
    expect(() => createBodySizeLimit(0)).toThrow("limitInBytes must be a positive number.");
    expect(() => createBodySizeLimit(Number.NaN)).toThrow(
      "limitInBytes must be a positive number.",
    );
  });

  it("passes requests without a Content-Length header", async () => {
    const app = buildApp({ bodyLimit: 1024 });

    await request(app).get("/health").expect(200);
  });

  it("passes requests under the limit", async () => {
    const app = buildApp({ bodyLimit: 1024 });

    await request(app).post("/echo").send({ small: true }).expect(201);
  });

  it("rejects requests over the limit with 413", async () => {
    const app = buildApp({ bodyLimit: 10 });

    const response = await request(app)
      .post("/echo")
      .send({ definitely: "larger than ten bytes" })
      .expect(413);

    const body = response.body as ApiErrorResponse;
    expect(body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("rejects an invalid Content-Length header with 400", () => {
    const middleware = createBodySizeLimit(1024);
    const request_ = {
      header: (name: string) => (name === "content-length" ? "not-a-number" : undefined),
    } as unknown as Request;

    let caught: unknown;
    middleware(
      request_,
      {} as Response,
      ((error?: unknown) => {
        caught = error;
      }) as NextFunction,
    );

    expect(caught).toBeInstanceOf(Error);
    expect((caught as { code?: string }).code).toBe("BAD_REQUEST");
  });
});
