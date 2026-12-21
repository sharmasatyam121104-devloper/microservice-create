import http from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const testRegistry = {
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
};

vi.mock("@microservice-create/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@microservice-create/config")>();

  return {
    ...actual,
    loadServiceRegistry: () => testRegistry,
  };
});

let downstreamServer: http.Server;

beforeAll(async () => {
  downstreamServer = http.createServer((incomingRequest, outgoingResponse) => {
    outgoingResponse.statusCode = 200;
    outgoingResponse.setHeader("content-type", "application/json");
    outgoingResponse.end(
      JSON.stringify({
        url: incomingRequest.url,
        requestId: incomingRequest.headers["x-request-id"],
        correlationId: incomingRequest.headers["x-correlation-id"],
      }),
    );
  });

  await new Promise<void>((resolve) => {
    downstreamServer.listen(0, "127.0.0.1", resolve);
  });

  const address = downstreamServer.address() as AddressInfo;
  process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    downstreamServer.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
});

describe("API Gateway proxy", () => {
  it("proxies a request and propagates request identifiers", async () => {
    vi.resetModules();
    const { createApp } = await import("../src/app.js");
    const { app } = createApp();

    const response = await request(app)
      .get("/api/v1/auth/status")
      .set("x-request-id", "proxy-request-1")
      .set("x-correlation-id", "correlation-1");

    expect(response.status).toBe(200);
    expect(response.body.url).toBe("/api/v1/auth/status");
    expect(response.body.requestId).toBe("proxy-request-1");
    expect(response.body.correlationId).toBe("correlation-1");
    expect(response.headers["x-request-id"]).toBe("proxy-request-1");
  });

  it("returns a consistent bad gateway response when a service is offline", async () => {
    vi.resetModules();
    process.env.AUTH_SERVICE_URL = "http://127.0.0.1:1";
    const { createApp } = await import("../src/app.js");
    const { app } = createApp();

    const response = await request(app)
      .get("/api/v1/auth/status")
      .set("x-request-id", "proxy-request-2");

    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe("BAD_GATEWAY");
    expect(response.body.error.requestId).toBe("proxy-request-2");
  });
});
