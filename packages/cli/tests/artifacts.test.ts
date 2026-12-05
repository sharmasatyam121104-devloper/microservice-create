import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  generateArtifact,
  generateService,
  planArtifact,
  type ArtifactPlan,
} from "../src/lib/generator/index.js";
import {
  disableServerDatabase,
  enableServerDatabase,
} from "../src/lib/generator/database-toggle.js";
import { run } from "../src/run.js";
import { createCapturedIo, stderrText, stdoutText } from "./helpers.js";

const fixtureRoots: string[] = [];

function createFixtureWorkspace(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "msc-artifacts-"));
  fixtureRoots.push(root);

  mkdirSync(path.join(root, "packages"), { recursive: true });
  mkdirSync(path.join(root, "apps"), { recursive: true });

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
            packageName: "@microservice-scapfold/api-gateway",
            directory: "apps/api-gateway",
            port: 4000,
            internalUrl: "http://api-gateway:4000",
            public: true,
            hasDatabase: false,
          },
        ],
      },
      null,
      2,
    )}\n`,
  );

  writeFileSync(
    path.join(root, ".env.example"),
    [
      "NODE_ENV=development",
      "# BEGIN GENERATED GATEWAY SERVICE URLS",
      "# END GENERATED GATEWAY SERVICE URLS",
      "",
    ].join("\n"),
  );

  writeFileSync(
    path.join(root, "docker-compose.yml"),
    [
      "services:",
      "  # BEGIN GENERATED SERVICES",
      "  # END GENERATED SERVICES",
      "  api-gateway:",
      "    environment:",
      "      # BEGIN GENERATED GATEWAY ENVIRONMENT",
      "      # END GENERATED GATEWAY ENVIRONMENT",
      "    depends_on:",
      "      # BEGIN GENERATED GATEWAY DEPENDENCIES",
      "      # END GENERATED GATEWAY DEPENDENCIES",
      "",
    ].join("\n"),
  );

  writeFileSync(
    path.join(root, "docker-compose.dev.yml"),
    ["services:", "  # BEGIN GENERATED DEV SERVICES", "  # END GENERATED DEV SERVICES", ""].join(
      "\n",
    ),
  );

  return root;
}

interface FixtureOptions {
  readonly name?: string;
  readonly database?: "mongodb" | "prisma";
}

function createServiceWorkspace(options: FixtureOptions = {}): string {
  const root = createFixtureWorkspace();

  generateService(
    {
      name: options.name ?? "billing",
      database: options.database ?? "mongodb",
      exposeInDev: true,
      dryRun: false,
      skipNpm: true,
    },
    { cwd: root, runCommand: () => undefined, log: () => undefined },
  );

  return root;
}

function markServiceStateless(root: string, name: string): void {
  const registryPath = path.join(root, "service-registry.json");
  const registry = JSON.parse(readFileSync(registryPath, "utf8")) as {
    services: Array<Record<string, unknown>>;
  };
  const service = registry.services.find((entry) => entry.name === `${name}-service`);

  if (!service) {
    throw new Error(`Fixture service "${name}-service" was not found.`);
  }

  service.hasDatabase = false;
  delete service.databaseName;
  delete service.databaseProvider;
  delete service.hasRedis;

  writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
}

function createLegacyServiceWorkspace(name = "audit"): string {
  const root = createFixtureWorkspace();
  const serviceDirectory = path.join(root, "apps", "services", `${name}-service`);
  const registryPath = path.join(root, "service-registry.json");
  const registry = JSON.parse(readFileSync(registryPath, "utf8")) as {
    services: Array<Record<string, unknown>>;
  };

  registry.services.push({
    name: `${name}-service`,
    type: "service",
    packageName: `@microservice-scapfold/${name}-service`,
    directory: `apps/services/${name}-service`,
    port: 4004,
    internalUrl: `http://${name}-service:4004`,
    routePrefix: `/api/v1/${name}`,
    envKey: `${name.toUpperCase().replaceAll("-", "_")}_SERVICE_URL`,
    slug: name,
    hasDatabase: false,
    exposeInDev: true,
    generated: true,
  });

  writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);

  mkdirSync(path.join(serviceDirectory, "src", "config"), { recursive: true });
  mkdirSync(path.join(serviceDirectory, "tests"), { recursive: true });

  writeFileSync(
    path.join(serviceDirectory, "package.json"),
    `${JSON.stringify(
      {
        name: `@microservice-scapfold/${name}-service`,
        version: "0.1.0",
        type: "module",
        scripts: { typecheck: "tsc --noEmit", test: "vitest run" },
        dependencies: { zod: "3.25.76" },
      },
      null,
      2,
    )}\n`,
  );

  writeFileSync(
    path.join(serviceDirectory, "src", "config", "env.ts"),
    [
      'import { z } from "zod";',
      "",
      "const commonEnvSchema = z.object({ SERVICE_NAME: z.string() });",
      `const ${name}EnvSchema = commonEnvSchema.extend({`,
      "});",
      "",
      `export const env = ${name}EnvSchema.parse({`,
      `  SERVICE_NAME: process.env.SERVICE_NAME ?? "${name}-service",`,
      "  PORT: Number(process.env.PORT ?? 4004),",
      "});",
      "",
    ].join("\n"),
  );

  writeFileSync(
    path.join(serviceDirectory, "src", "app.ts"),
    [
      'import express, { type Request, type Response } from "express";',
      'import type { HealthResponse } from "@microservice-scapfold/shared-types";',
      'import { env } from "./config/env.js";',
      "",
      "export function createApp() {",
      "  const app = express();",
      "",
      '  app.get("/health", (_request: Request, response: Response) => {',
      '    response.json({ status: "ok", service: env.SERVICE_NAME });',
      "  });",
      "",
      '  app.get("/ready", (_request: Request, response: Response) => {',
      "    const readiness: HealthResponse = {",
      '      status: "ok",',
      "      service: env.serviceName,",
      "      uptimeSeconds: Math.floor(process.uptime()),",
      "      timestamp: new Date().toISOString(),",
      '      database: "not-configured",',
      '      redis: "not-configured",',
      "    };",
      "",
      "    response.status(200).json(readiness);",
      "  });",
      "",
      "  return { app };",
      "}",
      "",
    ].join("\n"),
  );

  writeFileSync(
    path.join(serviceDirectory, "src", "server.ts"),
    [
      'import type { Server } from "node:http";',
      'import { createApp } from "./app.js";',
      'import { env } from "./config/env.js";',
      "",
      "const { app } = createApp();",
      "",
      "let server: Server | undefined;",
      "",
      "function startServer(): void {",
      "  server = app.listen(env.PORT, () => {",
      `    logger.info("${name} service started");`,
      "  });",
      "",
      '  server.on("error", (error) => {',
      "    console.error(error);",
      "  });",
      "",
      '  process.on("SIGTERM", () => {',
      "    server?.close(() => {",
      `      logger.info("${name} service stopped");`,
      "      process.exit(0);",
      "    });",
      "  });",
      "}",
      "",
      "startServer();",
      "",
    ].join("\n"),
  );

  writeFileSync(
    path.join(serviceDirectory, "tests", "health.test.ts"),
    [
      'import { describe, expect, it } from "vitest";',
      'import request from "supertest";',
      'import { createApp } from "../src/app.js";',
      "",
      'describe("/ready", () => {',
      "  const { app } = createApp();",
      "",
      '  it("returns readiness without a database dependency", async () => {',
      '    const response = await request(app).get("/ready");',
      "",
      "    expect(response.status).toBe(200);",
      '    expect(response.body.status).toBe("ok");',
      "  });",
      "});",
      "",
    ].join("\n"),
  );

  writeFileSync(path.join(serviceDirectory, ".env.example"), "PORT=4004\n");
  writeFileSync(
    path.join(serviceDirectory, "README.md"),
    `# ${name} service\n\n- Storage: in-memory example repository (data resets when the process restarts)\n`,
  );

  return root;
}

const noopRunner = (): void => undefined;
const noopLog = (): void => undefined;

function readServiceFile(root: string, relativePath: string): string {
  return readFileSync(path.join(root, relativePath), "utf8");
}

function toPosix(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

function createdRelativePaths(plan: ArtifactPlan): string[] {
  return [...plan.generatedFiles.keys()].map((filePath) =>
    toPosix(path.relative(plan.paths.root, filePath)),
  );
}

afterEach(() => {
  while (fixtureRoots.length > 0) {
    const root = fixtureRoots.pop();
    rmSync(root, { recursive: true, force: true });
  }
});

describe("planArtifact - module", () => {
  it("plans a module with route wiring and verification steps", () => {
    const root = createServiceWorkspace();
    const plan = planArtifact(
      { type: "module", name: "invoice", service: "billing", removal: false, dryRun: true },
      root,
    );

    const created = createdRelativePaths(plan);
    expect(created).toHaveLength(7);
    expect(created.some((p) => p.endsWith("src/modules/invoice/invoice.model.ts"))).toBe(true);
    expect(plan.mountPath).toBe("/api/v1/billing/invoice");

    const routes = plan.modifications.get(
      path.join(root, "apps/services/billing-service/src/routes/index.ts"),
    );
    expect(routes).toContain(
      'import { invoiceRouter } from "../modules/invoice/invoice.routes.js";',
    );
    expect(routes).toContain('apiRouter.use("/api/v1/billing/invoice", invoiceRouter);');
    expect(routes).toContain("apiRouter");

    expect(plan.verifySteps.map((step) => step.args.join(" "))).toEqual([
      "run typecheck --workspace @microservice-scapfold/billing-service",
      "run test --workspace @microservice-scapfold/billing-service",
    ]);
    expect(plan.npmSteps).toHaveLength(0);
  });

  it("skips the model for stateless services", () => {
    const root = createServiceWorkspace({ name: "audit" });
    markServiceStateless(root, "audit");
    const plan = planArtifact(
      { type: "module", name: "invoice", service: "audit", removal: false, dryRun: true },
      root,
    );

    expect(plan.generatedFiles.size).toBe(6);
    expect(createdRelativePaths(plan).some((p) => p.endsWith(".model.ts"))).toBe(false);
  });

  it("requires --service and validates names", () => {
    const root = createServiceWorkspace();

    generateArtifact(
      { type: "module", name: "example", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    expect(() =>
      planArtifact({ type: "module", name: "invoice", removal: false, dryRun: true }, root),
    ).toThrow("--service is required for the module type.");

    expect(() =>
      planArtifact(
        { type: "module", name: "Bad Name", service: "billing", removal: false, dryRun: true },
        root,
      ),
    ).toThrow("Module names must start with a letter");

    expect(() =>
      planArtifact(
        { type: "module", name: "example", service: "billing", removal: false, dryRun: true },
        root,
      ),
    ).toThrow('Module "example" already exists');
  });
});

describe("generateArtifact - module", () => {
  it("writes the module, wires routes, and runs verification", () => {
    const root = createServiceWorkspace();
    const commands: string[][] = [];
    const logs: string[] = [];

    const result = generateArtifact(
      { type: "module", name: "invoice", service: "billing", removal: false, dryRun: false },
      {
        cwd: root,
        runCommand: (args) => {
          commands.push(args);
        },
        log: (text) => {
          logs.push(text);
        },
      },
    );

    expect(result.applied).toBe(true);
    expect(
      existsSync(
        path.join(root, "apps/services/billing-service/src/modules/invoice/invoice.routes.ts"),
      ),
    ).toBe(true);

    const routes = readServiceFile(root, "apps/services/billing-service/src/routes/index.ts");
    expect(routes).toContain('apiRouter.use("/api/v1/billing/invoice", invoiceRouter);');

    expect(commands).toHaveLength(2);
    expect(logs.join("\n")).toContain('Created module "invoice" in billing-service.');
    expect(logs.join("\n")).toContain("Routes are mounted at /api/v1/billing/invoice.");
    expect(logs.join("\n")).toContain("generate test invoice --service billing");
  });

  it("changes nothing on a dry run", () => {
    const root = createServiceWorkspace();
    const routesBefore = readServiceFile(root, "apps/services/billing-service/src/routes/index.ts");

    const result = generateArtifact(
      { type: "module", name: "invoice", service: "billing", removal: false, dryRun: true },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    expect(result.applied).toBe(false);
    expect(existsSync(path.join(root, "apps/services/billing-service/src/modules/invoice"))).toBe(
      false,
    );
    expect(readServiceFile(root, "apps/services/billing-service/src/routes/index.ts")).toBe(
      routesBefore,
    );
  });

  it("rolls back routes and files when verification fails", () => {
    const root = createServiceWorkspace();
    const routesBefore = readServiceFile(root, "apps/services/billing-service/src/routes/index.ts");

    expect(() =>
      generateArtifact(
        { type: "module", name: "invoice", service: "billing", removal: false, dryRun: false },
        {
          cwd: root,
          runCommand: (args) => {
            if (args.includes("typecheck")) {
              throw new Error("typecheck failed");
            }
          },
          log: noopLog,
        },
      ),
    ).toThrow("typecheck failed");

    expect(readServiceFile(root, "apps/services/billing-service/src/routes/index.ts")).toBe(
      routesBefore,
    );
    expect(existsSync(path.join(root, "apps/services/billing-service/src/modules/invoice"))).toBe(
      false,
    );
  });

  it("removes a module together with its wiring and companion test", () => {
    const root = createServiceWorkspace();

    generateArtifact(
      { type: "module", name: "invoice", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    generateArtifact(
      { type: "test", name: "invoice", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    const logs: string[] = [];
    generateArtifact(
      { type: "module", name: "invoice", service: "billing", removal: true, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: (text) => logs.push(text) },
    );

    expect(existsSync(path.join(root, "apps/services/billing-service/src/modules/invoice"))).toBe(
      false,
    );
    expect(existsSync(path.join(root, "apps/services/billing-service/tests/invoice.test.ts"))).toBe(
      false,
    );

    const routes = readServiceFile(root, "apps/services/billing-service/src/routes/index.ts");
    expect(routes).not.toContain("invoiceRouter");
    expect(routes).toContain("apiRouter");
    expect(logs.join("\n")).toContain('Removed module "invoice" in billing-service.');
    expect(logs.join("\n")).toContain("tests/invoice.test.ts");
  });

  it("rejects removal when the module does not exist", () => {
    const root = createServiceWorkspace();

    expect(() =>
      planArtifact(
        { type: "module", name: "invoice", service: "billing", removal: true, dryRun: true },
        root,
      ),
    ).toThrow('Module "invoice" does not exist');
  });
});

describe("generateArtifact - components", () => {
  it("generates a repository with a model on database services", () => {
    const root = createServiceWorkspace();
    const moduleDirectory = path.join(root, "apps/services/billing-service/src/modules/hand");
    mkdirSync(moduleDirectory, { recursive: true });
    writeFileSync(path.join(moduleDirectory, "hand.types.ts"), "export interface HandRecord {}\n");

    const logs: string[] = [];
    generateArtifact(
      { type: "repository", name: "hand", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: (text) => logs.push(text) },
    );

    expect(existsSync(path.join(moduleDirectory, "hand.repository.ts"))).toBe(true);
    expect(existsSync(path.join(moduleDirectory, "hand.model.ts"))).toBe(true);
    expect(logs.join("\n")).toContain("hand.model.ts");
  });

  it("requires a complete module for controllers", () => {
    const root = createServiceWorkspace();
    const moduleDirectory = path.join(root, "apps/services/billing-service/src/modules/thin");
    mkdirSync(moduleDirectory, { recursive: true });
    writeFileSync(path.join(moduleDirectory, "thin.types.ts"), "export {};\n");

    expect(() =>
      generateArtifact(
        { type: "controller", name: "thin", service: "billing", removal: false, dryRun: false },
        { cwd: root, runCommand: noopRunner, log: noopLog },
      ),
    ).toThrow("is missing thin.schema.ts");

    expect(() =>
      planArtifact(
        { type: "controller", name: "ghost", service: "billing", removal: false, dryRun: true },
        root,
      ),
    ).toThrow('Module "ghost" does not exist');
  });

  it("supports removing and regenerating a module validator", () => {
    const root = createServiceWorkspace();

    generateArtifact(
      { type: "module", name: "example", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    const schemaPath = path.join(
      root,
      "apps/services/billing-service/src/modules/example/example.schema.ts",
    );

    generateArtifact(
      { type: "validator", name: "example", service: "billing", removal: true, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );
    expect(existsSync(schemaPath)).toBe(false);

    generateArtifact(
      { type: "validator", name: "example", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );
    expect(existsSync(schemaPath)).toBe(true);
    expect(readFileSync(schemaPath, "utf8")).toContain("createExampleSchema");
  });

  it("rejects component generation when the target file already exists", () => {
    const root = createServiceWorkspace();

    generateArtifact(
      { type: "module", name: "example", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    expect(() =>
      planArtifact(
        { type: "controller", name: "example", service: "billing", removal: false, dryRun: true },
        root,
      ),
    ).toThrow("already exists");

    expect(() =>
      planArtifact(
        { type: "validator", name: "example", service: "billing", removal: true, dryRun: true },
        root,
      ),
    ).not.toThrow(); // removal of an existing file is fine
  });
});

describe("generateArtifact - middleware and tests", () => {
  it("creates and removes a middleware", () => {
    const root = createServiceWorkspace();
    const middlewarePath = path.join(
      root,
      "apps/services/billing-service/src/middleware/timing.middleware.ts",
    );

    const logs: string[] = [];
    generateArtifact(
      { type: "middleware", name: "timing", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: (text) => logs.push(text) },
    );

    expect(existsSync(middlewarePath)).toBe(true);
    expect(readFileSync(middlewarePath, "utf8")).toContain("export function timingMiddleware");
    expect(logs.join("\n")).toContain("Wire it in src/app.ts");

    expect(() =>
      generateArtifact(
        { type: "middleware", name: "timing", service: "billing", removal: false, dryRun: false },
        { cwd: root, runCommand: noopRunner, log: noopLog },
      ),
    ).toThrow("already exists");

    generateArtifact(
      { type: "middleware", name: "timing", service: "billing", removal: true, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );
    expect(existsSync(middlewarePath)).toBe(false);
  });

  it("generates a module test for known modules and a smoke test otherwise", () => {
    const root = createServiceWorkspace();

    generateArtifact(
      { type: "module", name: "invoice", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    generateArtifact(
      { type: "test", name: "invoice", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    const moduleTest = readServiceFile(root, "apps/services/billing-service/tests/invoice.test.ts");
    expect(moduleTest).toContain("vi.mock");
    expect(moduleTest).toContain("/api/v1/billing/invoice/items");

    const logs: string[] = [];
    generateArtifact(
      { type: "test", name: "smoke", service: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: (text) => logs.push(text) },
    );

    const smokeTest = readServiceFile(root, "apps/services/billing-service/tests/smoke.test.ts");
    expect(smokeTest).toContain("reports degraded readiness while MongoDB is disconnected");
    expect(logs.join("\n")).toContain("service smoke test");

    generateArtifact(
      { type: "test", name: "smoke", service: "billing", removal: true, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );
    expect(existsSync(path.join(root, "apps/services/billing-service/tests/smoke.test.ts"))).toBe(
      false,
    );
  });
});

describe("generateArtifact - database", () => {
  it("enables the database on a stateless service", () => {
    const root = createLegacyServiceWorkspace("audit");
    const commands: string[][] = [];

    const plan = planArtifact(
      { type: "database", name: "audit", removal: false, dryRun: true },
      root,
    );
    expect(plan.databaseName).toBe("microservice_scapfold_audit");
    expect(plan.npmSteps.map((step) => step.args.join(" "))).toEqual([
      "install --no-audit --no-fund",
    ]);

    generateArtifact(
      { type: "database", name: "audit", removal: false, dryRun: false },
      {
        cwd: root,
        runCommand: (args) => {
          commands.push(args);
        },
        log: noopLog,
      },
    );

    expect(commands).toHaveLength(3);

    const serviceDirectory = path.join(root, "apps/services/audit-service");
    const app = readFileSync(path.join(serviceDirectory, "src/app.ts"), "utf8");
    expect(app).toContain("isDatabaseReady()");
    expect(app).toContain(
      'import { getDatabaseStatus, isDatabaseReady } from "./config/database.js";',
    );

    const server = readFileSync(path.join(serviceDirectory, "src/server.ts"), "utf8");
    expect(server).toContain("await connectToDatabase({");
    expect(server).toContain("await disconnectFromDatabase(logger);");

    const connectAt = server.indexOf("await connectToDatabase(");
    const listenAt = server.indexOf("app.listen(");
    const closeAt = server.indexOf("server?.close");
    const disconnectAt = server.indexOf("await disconnectFromDatabase(");
    const stoppedAt = server.indexOf(' stopped");');
    expect(connectAt).toBeLessThan(listenAt);
    expect(disconnectAt).toBeGreaterThan(closeAt);
    expect(disconnectAt).toBeLessThan(stoppedAt);

    const env = readFileSync(path.join(serviceDirectory, "src/config/env.ts"), "utf8");
    expect(env).toContain("MONGODB_URI: z");
    expect(env).toContain("microservice_scapfold_audit");

    const packageJson = readFileSync(path.join(serviceDirectory, "package.json"), "utf8");
    expect(packageJson).toContain('"mongoose": "9.11.4"');

    const healthTest = readFileSync(path.join(serviceDirectory, "tests/health.test.ts"), "utf8");
    expect(healthTest).toContain("reports degraded readiness when MongoDB is not connected");

    expect(existsSync(path.join(serviceDirectory, "src/config/database.ts"))).toBe(true);

    const registry = JSON.parse(readServiceFile(root, "service-registry.json")) as {
      services: Array<{ name: string; hasDatabase: boolean; databaseName?: string }>;
    };
    const audit = registry.services.find((service) => service.name === "audit-service");
    expect(audit?.hasDatabase).toBe(true);
    expect(audit?.databaseName).toBe("microservice_scapfold_audit");

    const compose = readServiceFile(root, "docker-compose.yml");
    expect(compose).toContain(
      "MONGODB_URI: ${MONGODB_URI:-mongodb://mongo:27017/microservice_scapfold_audit}",
    );
    expect(compose).toContain("condition: service_healthy");
  });

  it("rejects enabling twice and guards stray mongoose imports", () => {
    const root = createServiceWorkspace();

    expect(() =>
      planArtifact({ type: "database", name: "billing", removal: false, dryRun: true }, root),
    ).toThrow("already database-backed");

    const stateless = createLegacyServiceWorkspace("audit");
    const stray = path.join(
      stateless,
      "apps/services/audit-service/src/modules/legacy/legacy.model.ts",
    );
    mkdirSync(path.dirname(stray), { recursive: true });
    writeFileSync(stray, 'import { Schema } from "mongoose";\nexport const x = Schema;\n');

    expect(() =>
      planArtifact({ type: "database", name: "audit", removal: false, dryRun: true }, stateless),
    ).toThrow("already import mongoose");
  });

  it("rolls back every database change when a step fails", () => {
    const root = createLegacyServiceWorkspace("audit");
    const appBefore = readServiceFile(root, "apps/services/audit-service/src/app.ts");
    const registryBefore = readServiceFile(root, "service-registry.json");

    expect(() =>
      generateArtifact(
        { type: "database", name: "audit", removal: false, dryRun: false },
        {
          cwd: root,
          runCommand: (args) => {
            if (args.includes("install")) {
              throw new Error("network down");
            }
          },
          log: noopLog,
        },
      ),
    ).toThrow("network down");

    expect(readServiceFile(root, "apps/services/audit-service/src/app.ts")).toBe(appBefore);
    expect(readServiceFile(root, "service-registry.json")).toBe(registryBefore);
    expect(existsSync(path.join(root, "apps/services/audit-service/src/config/database.ts"))).toBe(
      false,
    );
    expect(readServiceFile(root, "apps/services/audit-service/package.json")).not.toContain(
      '"mongoose"',
    );
  });

  it("disables the database and reverses every change", () => {
    const root = createLegacyServiceWorkspace("billing");
    const commands: string[][] = [];

    generateArtifact(
      { type: "database", name: "billing", removal: false, dryRun: false },
      { cwd: root, runCommand: noopRunner, log: noopLog },
    );

    generateArtifact(
      { type: "database", name: "billing", removal: true, dryRun: false },
      {
        cwd: root,
        runCommand: (args) => {
          commands.push(args);
        },
        log: noopLog,
      },
    );

    expect(commands).toHaveLength(3);

    const serviceDirectory = path.join(root, "apps/services/billing-service");
    const app = readFileSync(path.join(serviceDirectory, "src/app.ts"), "utf8");
    expect(app).not.toContain("isDatabaseReady()");
    expect(app).not.toContain("config/database.js");

    const server = readFileSync(path.join(serviceDirectory, "src/server.ts"), "utf8");
    expect(server).not.toContain("connectToDatabase");

    const env = readFileSync(path.join(serviceDirectory, "src/config/env.ts"), "utf8");
    expect(env).not.toContain("MONGODB_URI");

    expect(readFileSync(path.join(serviceDirectory, "package.json"), "utf8")).not.toContain(
      '"mongoose"',
    );
    expect(existsSync(path.join(serviceDirectory, "src/config/database.ts"))).toBe(false);

    const registry = JSON.parse(readServiceFile(root, "service-registry.json")) as {
      services: Array<{ name: string; hasDatabase: boolean; databaseName?: string }>;
    };
    const billing = registry.services.find((service) => service.name === "billing-service");
    expect(billing?.hasDatabase).toBe(false);
    expect(billing?.databaseName).toBeUndefined();

    expect(readServiceFile(root, "docker-compose.yml")).not.toContain(
      "microservice_scapfold_billing",
    );
  });

  it("blocks disabling while database-backed modules remain", () => {
    const root = createServiceWorkspace();
    const stray = path.join(
      root,
      "apps/services/billing-service/src/modules/legacy/legacy.model.ts",
    );
    mkdirSync(path.dirname(stray), { recursive: true });
    writeFileSync(stray, 'import { Schema } from "mongoose";\nexport const x = Schema;\n');

    expect(() =>
      planArtifact({ type: "database", name: "billing", removal: true, dryRun: true }, root),
    ).toThrow("generate remove module");

    expect(() =>
      planArtifact({ type: "database", name: "audit", removal: true, dryRun: true }, root),
    ).toThrow('Unknown service "audit"');
  });

  it("rejects disabling when the service is stateless", () => {
    const root = createLegacyServiceWorkspace("audit");

    expect(() =>
      planArtifact({ type: "database", name: "audit", removal: true, dryRun: true }, root),
    ).toThrow("not database-backed");
  });
});

describe("server surgery", () => {
  const legacyServer = `import type { Server } from "node:http";
import { createApp } from "./app.js";
import { env } from "./config/env.js";

const { app, logger } = createApp();

let server: Server | undefined;
let isShuttingDown = false;

function startServer(): void {
  server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT }, "Auth service started");
  });

  server.on("error", (error) => {
    logger.fatal({ err: error }, "Auth service server error");
  });
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;
  logger.info({ signal }, "Auth service is shutting down");

  try {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        });
      });
    }

    logger.info("Auth service stopped");
    process.exit(0);
  } catch (error) {
    logger.error({ err: error }, "Auth service shutdown failed");
    process.exit(1);
  }
}

startServer();
`;

  it("converts a legacy synchronous startServer when enabling", () => {
    const enabled = enableServerDatabase(legacyServer);

    expect(enabled).toContain("async function startServer(): Promise<void> {");
    expect(enabled).toContain("void startServer();");
    expect(enabled).toContain(
      'import { connectToDatabase, disconnectFromDatabase } from "./config/database.js";',
    );

    const connectAt = enabled.indexOf("await connectToDatabase(");
    const listenAt = enabled.indexOf("app.listen(");
    const closeAt = enabled.indexOf("server?.close");
    const disconnectAt = enabled.indexOf("await disconnectFromDatabase(");
    const stoppedAt = enabled.indexOf(' stopped");');
    expect(connectAt).toBeLessThan(listenAt);
    expect(disconnectAt).toBeGreaterThan(closeAt);
    expect(disconnectAt).toBeLessThan(stoppedAt);

    expect(() => enableServerDatabase(enabled)).toThrow("already connects to a database");
  });

  it("reverts the calls while keeping the modern shape on disable", () => {
    const enabled = enableServerDatabase(legacyServer);
    const disabled = disableServerDatabase(enabled);

    expect(disabled).not.toContain("connectToDatabase(");
    expect(disabled).not.toContain("disconnectFromDatabase");
    expect(disabled).not.toContain('from "./config/database.js"');
    expect(disabled).toContain("async function startServer(): Promise<void> {");
    expect(disabled).toContain("void startServer();");
    expect(disabled).toContain('logger.info("Auth service stopped");');

    expect(() => disableServerDatabase(legacyServer)).toThrow(
      "the server does not connect to a database",
    );
  });

  it("rejects hand-modified startServer bodies", () => {
    const modified = legacyServer.replace(
      "function startServer(): void {",
      "async function startServer(): Promise<void> {",
    );

    expect(() => enableServerDatabase(modified)).toThrow("the startServer body was modified");
  });
});

describe("generateArtifact - remove service", () => {
  it("removes the service, registry entry, scripts, and Compose blocks", () => {
    const root = createServiceWorkspace();
    const commands: string[][] = [];
    const logs: string[] = [];

    generateArtifact(
      { type: "service", name: "billing", removal: true, dryRun: false },
      {
        cwd: root,
        runCommand: (args) => {
          commands.push(args);
        },
        log: (text) => {
          logs.push(text);
        },
      },
    );

    expect(commands.map((args) => args.join(" "))).toEqual(["install --no-audit --no-fund"]);
    expect(existsSync(path.join(root, "apps/services/billing-service"))).toBe(false);

    const registry = JSON.parse(readServiceFile(root, "service-registry.json")) as {
      services: Array<{ name: string }>;
    };
    expect(registry.services.some((service) => service.name === "billing-service")).toBe(false);

    const rootPackage = JSON.parse(readServiceFile(root, "package.json")) as {
      scripts: Record<string, string>;
    };
    expect(rootPackage.scripts["dev:billing"]).toBeUndefined();
    expect(rootPackage.scripts["dev:all"]).toBeDefined();

    expect(readServiceFile(root, "docker-compose.yml")).not.toContain("billing-service:");
    expect(readServiceFile(root, ".env.example")).not.toContain("BILLING_SERVICE_URL");
    expect(logs.join("\n")).toContain("Removed billing-service from the workspace.");
  });

  it("refuses to remove the gateway", () => {
    const root = createServiceWorkspace();

    expect(() =>
      planArtifact({ type: "service", name: "api-gateway", removal: true, dryRun: true }, root),
    ).toThrow("gateway cannot be removed");
  });

  it("restores the directory and registry when installation fails", () => {
    const root = createServiceWorkspace();
    const registryBefore = readServiceFile(root, "service-registry.json");

    expect(() =>
      generateArtifact(
        { type: "service", name: "billing", removal: true, dryRun: false },
        {
          cwd: root,
          runCommand: (args) => {
            if (args[0] === "install") {
              throw new Error("install failed");
            }
          },
          log: noopLog,
        },
      ),
    ).toThrow("install failed");

    expect(existsSync(path.join(root, "apps/services/billing-service/src/app.ts"))).toBe(true);
    expect(readServiceFile(root, "service-registry.json")).toBe(registryBefore);
  });
});

describe("generate command grammar", () => {
  it("generates a module through the CLI with --dry-run", async () => {
    const root = createServiceWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "module", "invoice", "--service", "billing", "--dry-run"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("Create module");
    expect(stdoutText(capture)).toContain("Dry run: would create");
    expect(existsSync(path.join(root, "apps/services/billing-service/src/modules/invoice"))).toBe(
      false,
    );
  });

  it("reports missing --service and unknown remove types", async () => {
    const root = createServiceWorkspace();

    const missingService = createCapturedIo();
    const missingExit = await run({
      argv: ["generate", "module", "invoice"],
      cwd: root,
      io: missingService.io,
    });
    expect(missingExit).toBe(1);
    expect(stderrText(missingService)).toContain("--service is required for the module type.");

    const bareRemove = createCapturedIo();
    const bareExit = await run({ argv: ["generate", "remove"], cwd: root, io: bareRemove.io });
    expect(bareExit).toBe(1);
    expect(stderrText(bareRemove)).toContain("Missing type and name after");

    const unknownType = createCapturedIo();
    const unknownExit = await run({
      argv: ["generate", "remove", "nope", "invoice"],
      cwd: root,
      io: unknownType.io,
    });
    expect(unknownExit).toBe(1);
    expect(stderrText(unknownType)).toContain('Unknown type "nope"');
  });

  it("rejects service-only flags on artifact types", async () => {
    const root = createServiceWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "module", "invoice", "--service", "billing", "--db", "mongodb"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("--db is only valid when generating a service.");
    expect(existsSync(path.join(root, "apps/services/billing-service/src/modules/invoice"))).toBe(
      false,
    );
  });

  it("runs database and removal flows through the CLI", async () => {
    const root = createLegacyServiceWorkspace("audit");
    const enableCapture = createCapturedIo();

    const enableExit = await run({
      argv: ["generate", "database", "audit", "--dry-run"],
      cwd: root,
      io: enableCapture.io,
    });
    expect(enableExit).toBe(0);
    expect(stdoutText(enableCapture)).toContain("Enable database on audit");
    expect(stdoutText(enableCapture)).toContain("microservice_scapfold_audit");

    const removeCapture = createCapturedIo();
    const removeExit = await run({
      argv: ["generate", "remove", "service", "audit", "--no-verify"],
      cwd: root,
      io: removeCapture.io,
    });
    expect(removeExit).toBe(0);
    expect(stdoutText(removeCapture)).toContain("Removed audit-service from the workspace.");
    expect(existsSync(path.join(root, "apps/services/audit-service"))).toBe(false);
  });
});
