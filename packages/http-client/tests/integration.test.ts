import { createServer, type Server } from "node:http";
import { createErrorHandler } from "@microservice-scapfold/errors";
import { createRateLimiter } from "@microservice-scapfold/security";
import express from "express";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { CircuitOpenError, HttpStatusError, ServiceClient } from "../src/index.js";

const silentLogger = {
  error: () => undefined,
  warn: () => undefined,
  fatal: () => undefined,
  info: () => undefined,
  debug: () => undefined,
  trace: () => undefined,
} as never;

const servers: Server[] = [];

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    await new Promise<void>((resolve) => {
      server?.close(() => {
        resolve();
      });
    });
    server?.closeAllConnections?.();
  }
});

async function startServiceApp(options: {
  rateLimit?: { limit: number; windowMs: number };
}): Promise<string> {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "1mb" }));

  if (options.rateLimit !== undefined) {
    app.use(createRateLimiter(options.rateLimit));
  }

  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok", service: "integration-service" });
  });

  app.post("/items", (request, response) => {
    response.status(201).json({ received: request.body });
  });

  app.use(createErrorHandler({ logger: silentLogger, isProduction: false }));

  const server = createServer(app);
  servers.push(server);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

function track(client: ServiceClient): ServiceClient {
  return client;
}

describe("ServiceClient against a real service stack", () => {
  it("round-trips through security middleware and reads rate-limit headers", async () => {
    const baseUrl = await startServiceApp({
      rateLimit: { limit: 50, windowMs: 60_000 },
    });

    const client = track(new ServiceClient({ baseUrl }));

    // Health probes are exempt from the limiter: no rate-limit headers there.
    const health = await client.get<{ status: string; service: string }>("/health");

    expect(health.status).toBe(200);
    expect(health.data.service).toBe("integration-service");

    // Regular API traffic flows through the limiter and carries its headers.
    const created = await client.post<{ received: unknown }>("/items", { name: "First" });

    expect(created.status).toBe(201);
    expect(created.data.received).toEqual({ name: "First" });
    expect(created.headers.get("ratelimit-limit")).toBe("50");
    expect(created.headers.get("ratelimit-remaining")).toBe("49");
  });

  it("retries a throttled endpoint and finally surfaces the 429", async () => {
    const baseUrl = await startServiceApp({
      rateLimit: { limit: 1, windowMs: 60_000 },
    });

    const client = track(
      new ServiceClient({
        baseUrl,
        retry: { maxAttempts: 3 },
        retryNonIdempotent: true,
      }),
    );

    // First request consumes the single allowed slot.
    await client.post("/items", { name: "First" });

    await expect(client.post("/items", { name: "Second" })).rejects.toSatisfy((error: unknown) => {
      return error instanceof HttpStatusError && error.status === 429;
    });
  });

  it("opens the circuit after repeated connection failures to a dead port", async () => {
    // Bind and immediately close a port so nothing is listening on it.
    const probe = createServer();
    await new Promise<void>((resolve) => {
      probe.listen(0, "127.0.0.1", resolve);
    });
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((resolve) => {
      probe.close(() => {
        resolve();
      });
    });

    const client = track(
      new ServiceClient({
        baseUrl: `http://127.0.0.1:${port}`,
        retry: { maxAttempts: 1 },
        circuitBreaker: { failureThreshold: 2, resetTimeoutMs: 60_000 },
      }),
    );

    await expect(client.get("/health")).rejects.toThrow();
    await expect(client.get("/health")).rejects.toThrow();

    expect(client.circuitSnapshot().state).toBe("open");

    await expect(client.get("/health")).rejects.toBeInstanceOf(CircuitOpenError);
  });
});
