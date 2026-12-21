import { describe, expect, it } from "vitest";
import {
  normalizeServiceName,
  serviceShortName,
  toEntityName,
  toLowerCamelCase,
  toPascalCase,
  toUpperSnakeCase,
} from "../src/lib/generator/names.js";

describe("normalizeServiceName", () => {
  it("adds the -service suffix and derives every identifier", () => {
    expect(normalizeServiceName("billing", "my_app_billing")).toEqual({
      name: "billing-service",
      baseName: "billing",
      slug: "billing",
      packageName: "@microservice-scapfold/billing-service",
      directory: "apps/services/billing-service",
      routePrefix: "/api/v1/billing",
      envKey: "BILLING_SERVICE_URL",
      databaseName: "my_app_billing",
    });
  });

  it("accepts an explicit -service suffix", () => {
    expect(normalizeServiceName("billing-service").name).toBe("billing-service");
    expect(normalizeServiceName("billing-service").baseName).toBe("billing");
  });

  it("normalizes case and surrounding whitespace", () => {
    expect(normalizeServiceName("  Billing ").name).toBe("billing-service");
  });

  it("rejects invalid names", () => {
    expect(() => normalizeServiceName("1billing")).toThrow("must start with a letter");
    expect(() => normalizeServiceName("billing service")).toThrow("must start with a letter");
    expect(() => normalizeServiceName("billing_service")).toThrow("must start with a letter");
  });
});

describe("case helpers", () => {
  it("converts between naming conventions", () => {
    expect(toPascalCase("my-billing")).toBe("MyBilling");
    expect(toLowerCamelCase("my-billing")).toBe("myBilling");
    expect(toUpperSnakeCase("my-billing")).toBe("MY_BILLING");
  });

  it("derives a singular entity name from a service name", () => {
    expect(toEntityName("products")).toBe("product");
    expect(toEntityName("billing")).toBe("billing");
    expect(toEntityName("categories")).toBe("category");
  });
});

describe("serviceShortName", () => {
  it("keeps the gateway name and strips the service suffix", () => {
    expect(
      serviceShortName({
        name: "api-gateway",
        type: "gateway",
        packageName: "@microservice-scapfold/api-gateway",
        directory: "apps/api-gateway",
        port: 4000,
        internalUrl: "http://api-gateway:4000",
        public: true,
        hasDatabase: false,
      }),
    ).toBe("gateway");

    expect(
      serviceShortName({
        name: "user-service",
        type: "service",
        packageName: "@microservice-scapfold/user-service",
        directory: "apps/services/user-service",
        port: 4002,
        internalUrl: "http://user-service:4002",
        routePrefix: "/api/v1/users",
        envKey: "USER_SERVICE_URL",
        slug: "users",
        hasDatabase: true,
        databaseName: "microservice_scapfold_user",
        exposeInDev: true,
      }),
    ).toBe("user");
  });
});
