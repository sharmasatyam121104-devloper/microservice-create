import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadServiceRegistry } from "@microservice-create/config";
import { afterEach, describe, expect, it } from "vitest";
import { run } from "../src/run.js";
import { createCapturedIo, stderrText, stdoutText } from "./helpers.js";

const fixtureRoots: string[] = [];

function createFixtureWorkspace(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "msc-list-info-"));
  fixtureRoots.push(root);

  writeFileSync(
    path.join(root, "package.json"),
    `${JSON.stringify(
      {
        name: "fixture-project",
        private: true,
        type: "module",
        workspaces: ["apps/*", "packages/*"],
        scripts: {},
      },
      null,
      2,
    )}\n`,
  );

  writeFileSync(
    path.join(root, "service-registry.json"),
    `${JSON.stringify(
      {
        version: 1,
        portRange: { start: 3000, assignmentStart: 4004, end: 4010 },
        services: [
          {
            name: "api-gateway",
            type: "gateway",
            packageName: "@microservice-create/api-gateway",
            directory: "apps/api-gateway",
            port: 4000,
            internalUrl: "http://api-gateway:4000",
            public: true,
            hasDatabase: false,
          },
          {
            name: "products-service",
            type: "service",
            packageName: "@microservice-create/products-service",
            directory: "apps/services/products-service",
            port: 4004,
            internalUrl: "http://products-service:4004",
            routePrefix: "/api/v1/products",
            envKey: "PRODUCTS_SERVICE_URL",
            slug: "products",
            hasDatabase: true,
            databaseName: "fixture_project_products",
            exposeInDev: true,
          },
        ],
      },
      null,
      2,
    )}\n`,
  );

  return root;
}

afterEach(() => {
  while (fixtureRoots.length > 0) {
    const root = fixtureRoots.pop();
    if (root !== undefined) {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

describe("list command", () => {
  it("prints a table of every registered service", async () => {
    const root = createFixtureWorkspace();
    const registry = loadServiceRegistry(root);
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["list"], cwd: root, io: capture.io });
    const output = stdoutText(capture);

    expect(exitCode).toBe(0);
    expect(output).toContain("NAME");
    expect(output).toContain("PORT");
    expect(output).toContain("ROUTE");

    for (const service of registry.services) {
      expect(output).toContain(service.name);
      expect(output).toContain(String(service.port));

      if (service.routePrefix !== undefined) {
        expect(output).toContain(service.routePrefix);
      }
    }
  });

  it("prints parseable JSON with --json", async () => {
    const root = createFixtureWorkspace();
    const registry = loadServiceRegistry(root);
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["list", "--json"], cwd: root, io: capture.io });
    const parsed = JSON.parse(stdoutText(capture)) as Array<{ name: string; port: number }>;

    expect(exitCode).toBe(0);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.map((service) => service.name)).toEqual(
      registry.services.map((service) => service.name),
    );
    expect(parsed.map((service) => service.port)).toEqual(
      registry.services.map((service) => service.port),
    );
  });
});

describe("info command", () => {
  it("prints a project summary without a name", async () => {
    const root = createFixtureWorkspace();
    const registry = loadServiceRegistry(root);
    const gateway = registry.services.find((service) => service.type === "gateway");
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["info"], cwd: root, io: capture.io });
    const output = stdoutText(capture);

    expect(exitCode).toBe(0);
    expect(output).toContain("Project root:");
    expect(output).toContain("Port range:");
    expect(output).toContain("Gateway:");
    expect(gateway).toBeDefined();
    expect(output).toContain(gateway?.name ?? "");
  });

  it("prints service details for a known name", async () => {
    const root = createFixtureWorkspace();
    const registry = loadServiceRegistry(root);
    const service =
      registry.services.find((entry) => entry.type === "gateway") ?? registry.services[0];
    expect(service).toBeDefined();

    const capture = createCapturedIo();
    const exitCode = await run({
      argv: ["info", service?.name ?? ""],
      cwd: root,
      io: capture.io,
    });
    const output = stdoutText(capture);

    expect(exitCode).toBe(0);
    expect(output).toContain(service?.name ?? "");
    expect(output).toContain(service?.directory ?? "");
    expect(output).toContain(String(service?.port ?? ""));
  });

  it("prints service details as JSON with --json", async () => {
    const root = createFixtureWorkspace();
    const registry = loadServiceRegistry(root);
    const service = registry.services[0];
    expect(service).toBeDefined();

    const capture = createCapturedIo();
    const exitCode = await run({
      argv: ["info", service?.name ?? "", "--json"],
      cwd: root,
      io: capture.io,
    });
    const parsed = JSON.parse(stdoutText(capture)) as { name: string; port: number };

    expect(exitCode).toBe(0);
    expect(parsed.name).toBe(service?.name);
    expect(parsed.port).toBe(service?.port);
  });

  it("fails for unknown service names", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["info", "nope-service"], cwd: root, io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain('Unknown service "nope-service"');
    expect(stderrText(capture)).toContain("Available:");
  });
});
