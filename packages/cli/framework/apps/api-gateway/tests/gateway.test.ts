import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";

const testRegistry = vi.hoisted(() => ({
  version: 1,
  portRange: { start: 3000, assignmentStart: 4004, end: 4010 },
  services: [
    {
      name: "api-gateway",
      type: "gateway" as const,
      packageName: "@microservice-create/api-gateway",
      directory: "apps/api-gateway",
      port: 4000,
      internalUrl: "http://api-gateway:4000",
      public: true,
      hasDatabase: false,
    },
    {
      name: "auth-service",
      type: "service" as const,
      packageName: "@microservice-create/auth-service",
      directory: "apps/services/auth-service",
      port: 4001,
      internalUrl: "http://auth-service:4001",
      routePrefix: "/api/v1/auth",
      envKey: "AUTH_SERVICE_URL",
      slug: "auth",
      hasDatabase: false,
      exposeInDev: true,
    },
  ],
}));

vi.mock("@microservice-create/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@microservice-create/config")>();

  return {
    ...actual,
    loadServiceRegistry: () => testRegistry,
  };
});

const { app } = createApp();

describe("API Gateway", () => {
  it("returns a liveness response", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.service).toBe("api-gateway");
  });

  it("echoes a safe incoming request id", async () => {
    const response = await request(app).get("/health").set("x-request-id", "gateway-request-123");

    expect(response.headers["x-request-id"]).toBe("gateway-request-123");
    expect(response.headers["x-correlation-id"]).toBe("gateway-request-123");
  });

  it("checks every registered downstream readiness endpoint", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));

    const response = await request(app).get("/ready");

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(env.serviceRoutes.length);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual(
      env.serviceRoutes.map((route) => `${route.target}/ready`),
    );
  });

  it("reports a degraded readiness response when a dependency is down", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "degraded" }), { status: 503 }),
    );

    const response = await request(app).get("/ready");

    expect(response.status).toBe(503);
    expect(response.body.status).toBe("degraded");
    expect(response.body.dependencies).toHaveLength(env.serviceRoutes.length);
  });

  it("returns a consistent not-found response", async () => {
    const response = await request(app).get("/does-not-exist");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
    expect(response.body.error.requestId).toBe(response.headers["x-request-id"]);
  });

  it("rejects oversized requests based on the Content-Length header", async () => {
    const response = await request(app)
      .post("/api/v1/auth/status")
      .set("content-length", String(10 * 1024 * 1024))
      .send("x");

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });
});
