import express from "express";
import pino from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createErrorHandler } from "../src/error-handler.js";
import { NotFoundError } from "../src/errors.js";

const logger = pino({ level: "silent" });

function createTestApp(isProduction: boolean = false) {
  const app = express();

  app.use((request, _response, next) => {
    const requestWithId = request as typeof request & { requestId?: string };
    requestWithId.requestId = request.header("x-request-id") ?? "unknown";
    next();
  });

  app.get("/missing", () => {
    throw new NotFoundError("Example resource was not found.");
  });

  app.get("/invalid", () => {
    z.object({ name: z.string().min(1) }).parse({ name: "" });
  });

  app.get("/unknown", () => {
    throw new Error("A sensitive internal detail");
  });

  app.use(createErrorHandler({ logger, isProduction }));

  return app;
}

describe("createErrorHandler", () => {
  it("returns a consistent error response for known errors", async () => {
    const response = await request(createTestApp())
      .get("/missing")
      .set("x-request-id", "request-123");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: "NOT_FOUND",
        message: "Example resource was not found.",
        requestId: "request-123",
      },
    });
  });

  it("returns validation details for invalid input", async () => {
    const response = await request(createTestApp()).get("/invalid");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(response.body.error.details[0].field).toBe("name");
  });

  it("hides unknown error messages in production", async () => {
    const response = await request(createTestApp(true)).get("/unknown");

    expect(response.status).toBe(500);
    expect(response.body.error.message).toBe("An unexpected error occurred.");
  });
});
