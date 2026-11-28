import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  generateService,
  planGeneration,
  promptAuthDatabase,
  type GenerationPlan,
} from "../src/lib/generator/index.js";
import { run } from "../src/run.js";
import { createCapturedIo, stderrText, stdoutText } from "./helpers.js";

const fixtureRoots: string[] = [];

function createFixtureWorkspace(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "msc-cli-"));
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

function readJson<T>(root: string, relativePath: string): T {
  return JSON.parse(readFileSync(path.join(root, relativePath), "utf8")) as T;
}

function toPosix(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

function generatedFile(plan: GenerationPlan, suffix: string): string {
  const entry = [...plan.generatedFiles].find(([filePath]) => toPosix(filePath).endsWith(suffix));
  return entry?.[1] ?? "";
}

afterEach(() => {
  while (fixtureRoots.length > 0) {
    const root = fixtureRoots.pop();
    rmSync(root, { recursive: true, force: true });
  }
});

describe("planGeneration", () => {
  it("derives names, an automatic port, and the file list", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      { name: "billing", hasDatabase: true, exposeInDev: true, dryRun: true },
      root,
    );

    expect(plan.port).toBe(4004);
    expect(plan.details.name).toBe("billing-service");
    expect(plan.details.routePrefix).toBe("/api/v1/billing");
    expect(plan.generatedFiles.size).toBeGreaterThan(15);
    expect(
      [...plan.generatedFiles.keys()].some((filePath) =>
        toPosix(filePath).endsWith("src/config/database.ts"),
      ),
    ).toBe(true);
    expect(plan.modifications.has(path.join(root, "service-registry.json"))).toBe(true);
    expect(plan.modifications.has(path.join(root, "docker-compose.yml"))).toBe(true);
  });

  it("reserves an explicitly requested port", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      { name: "billing", port: 4007, hasDatabase: false, exposeInDev: true, dryRun: true },
      root,
    );

    expect(plan.port).toBe(4007);
  });

  it("rejects ports outside the range and ports already in use", () => {
    const root = createFixtureWorkspace();

    expect(() =>
      planGeneration(
        { name: "billing", port: 9999, hasDatabase: true, exposeInDev: true, dryRun: true },
        root,
      ),
    ).toThrow("outside the configured range");

    expect(() =>
      planGeneration(
        { name: "billing", port: 4000, hasDatabase: true, exposeInDev: true, dryRun: true },
        root,
      ),
    ).toThrow("already used by the service registry");
  });

  it("rejects duplicate service names", () => {
    const root = createFixtureWorkspace();
    const registryPath = path.join(root, "service-registry.json");
    const registry = readJson<{ services: Array<Record<string, unknown>> }>(
      root,
      "service-registry.json",
    );

    registry.services.push({
      name: "billing-service",
      type: "service",
      packageName: "@microservice-scapfold/billing-service",
      directory: "apps/services/billing-service",
      port: 4004,
      internalUrl: "http://billing-service:4004",
      routePrefix: "/api/v1/billing",
      envKey: "BILLING_SERVICE_URL",
      slug: "billing",
      hasDatabase: false,
      exposeInDev: true,
    });
    writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);

    expect(() =>
      planGeneration({ name: "billing", hasDatabase: true, exposeInDev: true, dryRun: true }, root),
    ).toThrow('Service "billing-service" already exists in the registry.');
  });

  it("excludes database files for stateless services", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      { name: "audit", hasDatabase: false, exposeInDev: true, dryRun: true },
      root,
    );

    expect(
      [...plan.generatedFiles.keys()].some((filePath) =>
        toPosix(filePath).endsWith("src/config/database.ts"),
      ),
    ).toBe(false);
    expect(
      [...plan.generatedFiles.keys()].some((filePath) =>
        toPosix(filePath).endsWith("example.model.ts"),
      ),
    ).toBe(false);
  });

  it("renders a Mongoose user model when MongoDB is chosen for auth", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      {
        name: "auth",
        hasDatabase: true,
        exposeInDev: true,
        dryRun: true,
        authDatabase: "mongodb",
      },
      root,
    );

    expect(generatedFile(plan, "src/lib/database.ts")).toContain("mongoose.connect");
    expect(generatedFile(plan, "src/models/user.model.ts")).toContain("new Schema<UserRecord>");
    expect(generatedFile(plan, "src/controllers/auth.controller.ts")).toContain("UserModel");
    expect(generatedFile(plan, ".env.example")).toContain("MONGO_URI=");
    expect(generatedFile(plan, ".env")).toContain("MONGO_URI=");
    expect(generatedFile(plan, ".env.example")).toContain("JWT_SECRET=");
    expect(generatedFile(plan, "package.json")).toContain('"mongoose": "9.11.4"');
  });

  it("renders a Prisma user model when PostgreSQL is chosen for auth", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      {
        name: "auth",
        hasDatabase: true,
        exposeInDev: true,
        dryRun: true,
        authDatabase: "prisma",
      },
      root,
    );

    expect(generatedFile(plan, "prisma/schema.prisma")).toContain('provider = "postgresql"');
    expect(generatedFile(plan, "prisma/schema.prisma")).toContain("model User");
    expect(generatedFile(plan, "src/lib/database.ts")).toContain("new PrismaClient()");
    expect(generatedFile(plan, "src/controllers/auth.controller.ts")).toContain(
      "prisma.user.create",
    );
    expect(generatedFile(plan, ".env.example")).toContain('DATABASE_URL="postgresql://');
    expect(generatedFile(plan, ".env")).toContain('DATABASE_URL="postgresql://');
    expect(generatedFile(plan, ".env.example")).toContain("JWT_SECRET=");
    const manifest = generatedFile(plan, "package.json");
    expect(manifest).toContain('"@prisma/client": "6.19.3"');
    expect(manifest).toContain('"prisma": "6.19.3"');
    expect(manifest).not.toContain('"mongoose"');
  });
});

describe("auth database prompt", () => {
  it("asks which database the auth service should use", async () => {
    const prompts: string[] = [];
    const answers = ["2"];
    let index = 0;

    const database = await promptAuthDatabase(async (question) => {
      prompts.push(question);
      return answers[index++] ?? "";
    });

    expect(database).toBe("prisma");
    expect(prompts[0]).toContain("Auth ke liye kaun sa database chahiye?");
    expect(prompts[0]).toContain("1. MongoDB (Mongoose)");
    expect(prompts[0]).toContain("2. PostgreSQL (Prisma)");
  });

  it("defaults to MongoDB and retries invalid answers", async () => {
    const answers = ["maybe", ""];
    let index = 0;

    const database = await promptAuthDatabase(async () => answers[index++] ?? "");

    expect(database).toBe("mongodb");
    expect(index).toBe(2);
  });
});

describe("generateService", () => {
  it("writes files, updates the workspace, and runs verification steps", () => {
    const root = createFixtureWorkspace();
    const commands: string[][] = [];
    const logs: string[] = [];

    const result = generateService(
      { name: "billing", hasDatabase: true, exposeInDev: true, dryRun: false },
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
    expect(existsSync(path.join(root, "apps/services/billing-service/src/app.ts"))).toBe(true);
    expect(existsSync(path.join(root, "apps/services/billing-service/tests/health.test.ts"))).toBe(
      true,
    );

    const routeIndex = readFileSync(
      path.join(root, "apps/services/billing-service/src/routes/index.ts"),
      "utf8",
    );
    expect(routeIndex).toContain('apiRouter.use("/api/v1/billing", authRouter)');
    expect(routeIndex).not.toContain("/api/v1/billing/auth");

    const authRoutes = readFileSync(
      path.join(root, "apps/services/billing-service/src/routes/auth.routes.ts"),
      "utf8",
    );
    expect(authRoutes).toContain('path: "/api/v1/billing/refresh"');
    expect(authRoutes).not.toContain('path: "/auth/refresh"');

    const registry = readJson<{ services: Array<{ name: string; port: number }> }>(
      root,
      "service-registry.json",
    );
    expect(registry.services.some((service) => service.name === "billing-service")).toBe(true);
    expect(registry.services.find((service) => service.name === "billing-service")?.port).toBe(
      4004,
    );

    const rootPackageJson = readJson<{ scripts: Record<string, string> }>(root, "package.json");
    expect(rootPackageJson.scripts["dev:billing"]).toBe(
      "node scripts/show-service-urls.mjs billing && npm run dev --workspace @microservice-scapfold/billing-service",
    );
    expect(rootPackageJson.scripts["build:services"]).toContain(
      "@microservice-scapfold/billing-service",
    );

    const envExample = readFileSync(path.join(root, ".env.example"), "utf8");
    expect(envExample).toContain("BILLING_SERVICE_URL=http://127.0.0.1:4004");

    const compose = readFileSync(path.join(root, "docker-compose.yml"), "utf8");
    expect(compose).toContain("billing-service:");
    expect(compose).toContain("BILLING_SERVICE_URL: http://billing-service:4004");

    const composeDev = readFileSync(path.join(root, "docker-compose.dev.yml"), "utf8");
    expect(composeDev).toContain('"4004:4004"');

    expect(commands.map((args) => args.join(" "))).toEqual([
      "install --no-audit --no-fund",
      "run build:packages",
      "run typecheck --workspace @microservice-scapfold/billing-service",
      "run build --workspace @microservice-scapfold/billing-service",
      "run test --workspace @microservice-scapfold/billing-service",
    ]);

    expect(logs.join("\n")).toContain("Created billing-service.");
  });

  it("generates the Prisma client before typechecking a Prisma auth service", () => {
    const root = createFixtureWorkspace();
    const commands: string[][] = [];

    const result = generateService(
      {
        name: "auth",
        hasDatabase: true,
        exposeInDev: true,
        dryRun: false,
        authDatabase: "prisma",
      },
      {
        cwd: root,
        runCommand: (args) => {
          commands.push(args);
        },
      },
    );

    expect(result.applied).toBe(true);
    expect(commands.map((args) => args.join(" "))).toEqual([
      "install --no-audit --no-fund",
      "npx prisma generate --schema=apps/services/auth-service/prisma/schema.prisma",
      "run build:packages",
      "run typecheck --workspace @microservice-scapfold/auth-service",
      "run build --workspace @microservice-scapfold/auth-service",
      "run test --workspace @microservice-scapfold/auth-service",
    ]);

    const manifest = readJson<{ scripts: Record<string, string> }>(
      root,
      "apps/services/auth-service/package.json",
    );
    expect(manifest.scripts.postinstall).toBe("prisma generate");
  });

  it("prints a colorful Prisma checklist and a yellow CREATE DATABASE hint", () => {
    const root = createFixtureWorkspace();
    const logs: string[] = [];
    const tryCommands: string[][] = [];

    const result = generateService(
      {
        name: "auth",
        hasDatabase: true,
        exposeInDev: true,
        dryRun: false,
        authDatabase: "prisma",
      },
      {
        cwd: root,
        runCommand: () => undefined,
        tryRunCommand: (args) => {
          tryCommands.push(args);
          return {
            output: 'Error: P1003: Database "microservice_scapfold_auth" does not exist.',
            exitCode: 1,
          };
        },
        colors: true,
        log: (text) => {
          logs.push(text);
        },
      },
    );

    const output = logs.join("\n");
    const plain = ["\u001b[32m", "\u001b[33m", "\u001b[36m", "\u001b[0m"].reduce(
      (value, code) => value.split(code).join(""),
      output,
    );

    expect(result.applied).toBe(true);
    expect(
      readJson<{ scripts: Record<string, string> }>(root, "package.json").scripts["dev:auth"],
    ).toBe(
      "node scripts/show-service-urls.mjs auth && npm run dev --workspace @microservice-scapfold/auth-service",
    );
    expect(tryCommands.map((args) => args.join(" "))).toEqual([
      "npx prisma db push --schema=prisma/schema.prisma",
    ]);
    expect(output).toContain("\u001b[32m✅ Auth service generated with Prisma");
    expect(output).toContain("\u001b[33m📦 Prisma Setup - Do these steps:");
    expect(output).toContain("\u001b[36mdocker ps");
    expect(output).toContain(
      '\u001b[33m  docker exec -it my-postgres psql -U postgres -c "CREATE DATABASE microservice_scapfold_auth;"',
    );
    expect(plain).toContain(
      "npx prisma db push --schema=apps/services/auth-service/prisma/schema.prisma",
    );
    expect(plain).toContain('"The table public.User does not exist"');
    expect(existsSync(path.join(root, "apps/services/auth-service/src/server.ts"))).toBe(true);
  });

  it("rolls back and reports a failed prisma generate step", () => {
    const root = createFixtureWorkspace();
    const registryBefore = readFileSync(path.join(root, "service-registry.json"), "utf8");
    const logs: string[] = [];

    expect(() =>
      generateService(
        {
          name: "auth",
          hasDatabase: true,
          exposeInDev: true,
          dryRun: false,
          authDatabase: "prisma",
        },
        {
          cwd: root,
          runCommand: (args, description) => {
            logs.push(description);
            if (args[0] === "npx") {
              throw new Error("prisma generate exploded");
            }
          },
          log: (text) => {
            logs.push(text);
          },
        },
      ),
    ).toThrow("prisma generate exploded");

    expect(logs.join("\n")).toContain("Generating the Prisma Client");
    expect(logs.join("\n")).toContain("Generation failed. Rolling back changes.");
    expect(readFileSync(path.join(root, "service-registry.json"), "utf8")).toBe(registryBefore);
    expect(existsSync(path.join(root, "apps/services/auth-service"))).toBe(false);
  });

  it("changes nothing on a dry run", () => {
    const root = createFixtureWorkspace();
    const commands: string[][] = [];
    const logs: string[] = [];
    const registryBefore = readFileSync(path.join(root, "service-registry.json"), "utf8");

    const result = generateService(
      { name: "billing", hasDatabase: true, exposeInDev: true, dryRun: true },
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

    expect(result.applied).toBe(false);
    expect(commands).toHaveLength(0);
    expect(existsSync(path.join(root, "apps/services/billing-service"))).toBe(false);
    expect(readFileSync(path.join(root, "service-registry.json"), "utf8")).toBe(registryBefore);
    expect(logs.join("\n")).toContain("Dry run: would create");
    expect(logs.join("\n")).toContain("No files were changed.");
  });

  it("rolls back every change when a verification step fails", () => {
    const root = createFixtureWorkspace();
    const registryBefore = readFileSync(path.join(root, "service-registry.json"), "utf8");
    const logs: string[] = [];

    expect(() =>
      generateService(
        { name: "billing", hasDatabase: true, exposeInDev: true, dryRun: false },
        {
          cwd: root,
          runCommand: (args) => {
            if (args[1] === "typecheck") {
              throw new Error("boom");
            }
          },
          log: (text) => {
            logs.push(text);
          },
        },
      ),
    ).toThrow("boom");

    expect(readFileSync(path.join(root, "service-registry.json"), "utf8")).toBe(registryBefore);
    expect(existsSync(path.join(root, "apps/services/billing-service"))).toBe(false);
    expect(logs.join("\n")).toContain("Generation failed. Rolling back changes.");
  });
});

describe("generate command", () => {
  it("runs a dry run through the CLI", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "billing", "--dry-run"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("Service plan for billing-service");
    expect(stdoutText(capture)).toContain("port:      4004");
    expect(stdoutText(capture)).toContain("Dry run: would create");
    expect(readJson<{ services: unknown[] }>(root, "service-registry.json").services).toHaveLength(
      1,
    );
  });

  it("generates without verification when --no-verify is given", async () => {
    const root = createFixtureWorkspace();
    const first = createCapturedIo();

    const firstExit = await run({
      argv: ["generate", "billing", "--no-verify"],
      cwd: root,
      io: first.io,
    });

    expect(firstExit).toBe(0);
    expect(stdoutText(first)).toContain("Created billing-service.");
    expect(existsSync(path.join(root, "apps/services/billing-service/src/app.ts"))).toBe(true);

    const second = createCapturedIo();
    const secondExit = await run({
      argv: ["generate", "billing", "--no-verify"],
      cwd: root,
      io: second.io,
    });

    expect(secondExit).toBe(1);
    expect(stderrText(second)).toContain("already exists in the registry");
  });

  it("fails for missing names", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["generate"], cwd: root, io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("Missing required arguments");
  });

  it("accepts an explicit auth database choice", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "service", "auth", "--auth-db", "prisma", "--dry-run"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("auth db:   PostgreSQL (Prisma)");
  });

  it("requires an explicit auth database choice when not interactive", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "service", "auth", "--dry-run"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("--auth-db");
  });
});
