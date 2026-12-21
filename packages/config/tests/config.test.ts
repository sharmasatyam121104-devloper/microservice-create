import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseByteSize } from "../src/byte-size.js";
import { parseEnvironment } from "../src/env.js";

describe("parseEnvironment", () => {
  it("applies defaults for optional values", () => {
    const schema = z.object({
      PORT: z.coerce.number().int().positive().default(4000),
    });

    const result = parseEnvironment(schema, {});

    expect(result.PORT).toBe(4000);
  });

  it("rejects invalid values with a readable error", () => {
    const schema = z.object({
      PORT: z.coerce.number().int().positive(),
    });

    expect(() => parseEnvironment(schema, { PORT: "not-a-port" })).toThrow(
      "Invalid environment configuration",
    );
  });
});

describe("parseByteSize", () => {
  it("converts common units to bytes", () => {
    expect(parseByteSize("512kb")).toBe(512 * 1024);
    expect(parseByteSize("1mb")).toBe(1024 * 1024);
    expect(parseByteSize("2 gb")).toBe(2 * 1024 * 1024 * 1024);
  });

  it("rejects unsupported values", () => {
    expect(() => parseByteSize("large")).toThrow('Invalid byte size "large"');
  });
});

describe("service registry schema", () => {
  it("accepts project_service database names", async () => {
    const { serviceRegistrySchema } = await import("../src/service-registry.js");
    const result = serviceRegistrySchema.safeParse({
      version: 1,
      portRange: { start: 3000, assignmentStart: 4004, end: 4010 },
      databaseBase: "my_app",
      services: [
        {
          name: "api-gateway",
          type: "gateway",
          packageName: "@microservice-scapfold/api-gateway",
          directory: "apps/api-gateway",
          port: 4000,
          internalUrl: "http://api-gateway:4000",
          public: true,
          hasDatabase: false,
        },
        {
          name: "auth-service",
          type: "service",
          packageName: "@microservice-scapfold/auth-service",
          directory: "apps/services/auth-service",
          port: 4004,
          internalUrl: "http://auth-service:4004",
          routePrefix: "/api/v1/auth",
          envKey: "AUTH_SERVICE_URL",
          slug: "auth",
          hasDatabase: true,
          databaseName: "my_app_auth",
          databaseProvider: "mongodb",
          hasRedis: true,
          exposeInDev: true,
          generated: true,
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid database names", async () => {
    const { serviceRegistrySchema } = await import("../src/service-registry.js");
    const result = serviceRegistrySchema.safeParse({
      version: 1,
      portRange: { start: 3000, assignmentStart: 4004, end: 4010 },
      services: [
        {
          name: "api-gateway",
          type: "gateway",
          packageName: "@microservice-scapfold/api-gateway",
          directory: "apps/api-gateway",
          port: 4000,
          internalUrl: "http://api-gateway:4000",
          public: true,
          hasDatabase: false,
        },
        {
          name: "auth-service",
          type: "service",
          packageName: "@microservice-scapfold/auth-service",
          directory: "apps/services/auth-service",
          port: 4004,
          internalUrl: "http://auth-service:4004",
          routePrefix: "/api/v1/auth",
          envKey: "AUTH_SERVICE_URL",
          slug: "auth",
          hasDatabase: true,
          databaseName: "My-App-Auth",
          databaseProvider: "mongodb",
          hasRedis: true,
          exposeInDev: true,
          generated: true,
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});
