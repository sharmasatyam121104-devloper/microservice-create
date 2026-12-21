import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  generateService,
  planGeneration,
  promptDatabase,
  type GenerationPlan,
} from "../src/lib/generator/index.js";
import { readEnvValueFromContent } from "../src/lib/generator/env-prompts.js";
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

function modifiedFile(plan: GenerationPlan, suffix: string): string {
  const entry = [...plan.modifications].find(([filePath]) => toPosix(filePath).endsWith(suffix));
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
      { name: "billing", database: "mongodb", exposeInDev: true, dryRun: true },
      root,
    );

    expect(plan.port).toBe(4004);
    expect(plan.details.name).toBe("billing-service");
    expect(plan.details.routePrefix).toBe("/api/v1/billing");
    expect(plan.database).toBe("mongodb");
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
      { name: "billing", port: 4007, database: "mongodb", exposeInDev: true, dryRun: true },
      root,
    );

    expect(plan.port).toBe(4007);
  });

  it("rejects ports outside the range and ports already in use", () => {
    const root = createFixtureWorkspace();

    expect(() =>
      planGeneration(
        { name: "billing", port: 9999, database: "mongodb", exposeInDev: true, dryRun: true },
        root,
      ),
    ).toThrow("outside the configured range");

    expect(() =>
      planGeneration(
        { name: "billing", port: 4000, database: "mongodb", exposeInDev: true, dryRun: true },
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
      planGeneration(
        { name: "billing", database: "mongodb", exposeInDev: true, dryRun: true },
        root,
      ),
    ).toThrow('Service "billing-service" already exists in the registry.');
  });

  it("always includes database and Redis files", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      { name: "products", database: "mongodb", exposeInDev: true, dryRun: true },
      root,
    );
    const files = [...plan.generatedFiles.keys()].map(toPosix);

    expect(files.some((filePath) => filePath.endsWith("src/config/database.ts"))).toBe(true);
    expect(files.some((filePath) => filePath.endsWith("src/lib/redis.ts"))).toBe(true);
    expect(generatedFile(plan, "src/lib/redis.ts")).toContain("reconnectStrategy: () => false");
    expect(files.some((filePath) => filePath.endsWith("src/lib/cache.ts"))).toBe(true);
    expect(files.some((filePath) => filePath.endsWith("product.model.ts"))).toBe(true);
  });

  it("renders a normal Mongoose service without auth code", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      { name: "products", database: "mongodb", exposeInDev: true, dryRun: true },
      root,
    );

    expect(plan.auth).toBe(false);
    expect(generatedFile(plan, "src/lib/database.ts")).toContain("mongoose.connect");

    const routes = generatedFile(plan, "src/routes/product.routes.ts");
    expect(routes).toContain('import { Router } from "express";');
    expect(routes).toContain("const productRouter = Router();");
    expect(routes).toContain("export default productRouter;");
    expect(routes).not.toContain(".get(");
    expect(routes).not.toContain(".post(");
    expect(routes).not.toContain("controller");

    expect(generatedFile(plan, "src/controllers/product.controller.ts")).toContain(
      'import type { Request, Response } from "express";',
    );
    expect(generatedFile(plan, "src/services/product.service.ts")).toContain(
      "User yaha DB wala logic likhega",
    );
    expect(generatedFile(plan, "src/models/product.model.ts")).toContain(
      'mongoose.model("Product", productSchema)',
    );
    expect(generatedFile(plan, "src/app.ts")).toContain(
      'app.use("/api/v1/products", productRouter);',
    );
    expect(generatedFile(plan, "src/routes/index.ts")).toContain(
      "export const apiRouter = Router();",
    );
    expect(generatedFile(plan, "src/routes/index.ts")).not.toContain("productRouter");
    expect(generatedFile(plan, "src/modules/example/example.routes.ts")).toBe("");
    expect(generatedFile(plan, "src/controllers/auth.controller.ts")).toBe("");
    expect(generatedFile(plan, "src/routes/auth.routes.ts")).toBe("");
    expect(generatedFile(plan, "src/lib/jwt.ts")).toBe("");
    expect(generatedFile(plan, "src/middleware/auth.middleware.ts")).toBe("");
    expect(generatedFile(plan, "src/models/user.model.ts")).toBe("");
    expect(generatedFile(plan, "package.json")).not.toContain("jsonwebtoken");
    expect(generatedFile(plan, "package.json")).not.toContain("bcrypt");
    expect(generatedFile(plan, ".env.example")).not.toContain("JWT_SECRET");
    expect(generatedFile(plan, ".env.example")).not.toContain("REFRESH_TOKEN");
    expect(generatedFile(plan, ".env.example")).toContain("MONGODB_URI=");
    expect(generatedFile(plan, ".env")).toContain("MONGODB_URI=");
    expect(generatedFile(plan, ".env")).toContain('REDIS_URL="redis://localhost:6379"');
    expect(generatedFile(plan, "src/server.ts")).toContain(
      "Redis connection failed, server will not start",
    );
    expect(generatedFile(plan, "src/app.ts")).toContain("redis: getRedisStatus()");
    expect(generatedFile(plan, "package.json")).toContain('"mongoose": "9.11.4"');
    expect(generatedFile(plan, "package.json")).toContain('"redis": "4.7.0"');
    expect(modifiedFile(plan, "docker-compose.yml")).toContain("MONGODB_URI:");
    expect(modifiedFile(plan, "docker-compose.yml")).toContain(
      "REDIS_URL: ${DOCKER_REDIS_URL:-${REDIS_URL:-redis://redis:6379}}",
    );
  });

  it("renders a normal Prisma service without auth code", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      { name: "orders", database: "prisma", exposeInDev: true, dryRun: true },
      root,
    );

    expect(plan.auth).toBe(false);
    expect(generatedFile(plan, "prisma/schema.prisma")).toContain('provider = "postgresql"');
    expect(generatedFile(plan, "prisma/schema.prisma")).toContain("model Order {");
    expect(generatedFile(plan, "prisma/schema.prisma")).not.toContain("password");
    expect(generatedFile(plan, "src/models/order.model.ts")).toBe("");
    expect(generatedFile(plan, "src/lib/database.ts")).toContain("new PrismaClient()");
    expect(generatedFile(plan, "src/controllers/auth.controller.ts")).toBe("");
    expect(generatedFile(plan, "package.json")).not.toContain("jsonwebtoken");
    expect(generatedFile(plan, ".env.example")).not.toContain("JWT_SECRET");
    expect(generatedFile(plan, ".env.example")).toContain('DATABASE_URL="postgresql://');
    expect(generatedFile(plan, ".env")).toContain('DATABASE_URL="postgresql://');
    expect(generatedFile(plan, ".env")).toContain('REDIS_URL="redis://localhost:6379"');
    expect(generatedFile(plan, "src/server.ts")).toContain(
      "Redis connection failed, server will not start",
    );
    const manifest = generatedFile(plan, "package.json");
    expect(manifest).toContain('"@prisma/client": "6.19.3"');
    expect(manifest).toContain('"prisma": "6.19.3"');
    expect(manifest).toContain('"redis": "4.7.0"');
    expect(manifest).not.toContain('"mongoose"');
    expect(modifiedFile(plan, "docker-compose.yml")).toContain("DATABASE_URL:");
    expect(modifiedFile(plan, "docker-compose.yml")).toContain("postgres:");
    expect(modifiedFile(plan, "docker-compose.yml")).toContain("redis:");
  });

  it("renders the auth template only for the auth service", () => {
    const root = createFixtureWorkspace();
    const plan = planGeneration(
      { name: "auth", database: "mongodb", exposeInDev: true, dryRun: true },
      root,
    );

    expect(plan.auth).toBe(true);
    expect(generatedFile(plan, "src/controllers/auth.controller.ts")).toContain("registerUser");
    expect(generatedFile(plan, "src/controllers/auth.controller.ts")).toContain("loginUser");
    expect(generatedFile(plan, "src/routes/auth.routes.ts")).toContain("/register");
    expect(generatedFile(plan, "src/routes/auth.routes.ts")).toContain("/login");
    expect(generatedFile(plan, "src/routes/auth.routes.ts")).toContain("/refresh");
    expect(generatedFile(plan, "src/lib/jwt.ts")).toContain("generateTokenPair");
    expect(generatedFile(plan, "src/middleware/auth.middleware.ts")).toContain("verifyAccessToken");
    expect(generatedFile(plan, "src/models/user.model.ts")).toContain("new Schema<UserRecord>");
    expect(generatedFile(plan, "src/routes/index.ts")).toContain("authRouter");
    expect(generatedFile(plan, "package.json")).toContain('"jsonwebtoken": "9.0.3"');
    expect(generatedFile(plan, ".env.example")).toContain("JWT_SECRET");

    const rootEnv = modifiedFile(plan, ".env");    const authEnv = generatedFile(plan, ".env");
    const rootSecret = rootEnv.match(/^JWT_SECRET=(.+)$/m)?.[1] ?? "";
    const authSecret = authEnv.match(/^JWT_SECRET=(.+)$/m)?.[1] ?? "";
    expect(plan.jwtSecretGenerated).toBe(true);
    expect(rootSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(authSecret).toBe(rootSecret);
    expect(authEnv).not.toContain("replace-with-a-long-random-secret");
  });

  it("reuses an existing root JWT secret for the auth service", () => {
    const root = createFixtureWorkspace();
    writeFileSync(
      path.join(root, ".env"),
      "JWT_SECRET=user-provided-custom-secret\nCUSTOM_VALUE=preserved\n",
    );

    const plan = planGeneration(
      { name: "auth", database: "mongodb", exposeInDev: true, dryRun: true },
      root,
    );

    expect(plan.jwtSecretGenerated).toBe(false);
    expect(modifiedFile(plan, ".env")).toBe("");
    expect(generatedFile(plan, ".env")).toContain("JWT_SECRET=user-provided-custom-secret");
    expect(generatedFile(plan, ".env")).not.toContain("replace-with-a-long-random-secret");
    expect(readFileSync(path.join(root, ".env"), "utf8")).toBe(
      "JWT_SECRET=user-provided-custom-secret\nCUSTOM_VALUE=preserved\n",
    );
  });

  it("maps a local Redis URL for Docker without changing the root REDIS_URL", () => {
    const root = createFixtureWorkspace();
    writeFileSync(path.join(root, ".env"), "REDIS_URL=redis://127.0.0.1:6379\n");

    const plan = planGeneration(
      {
        name: "billing",
        database: "mongodb",
        exposeInDev: true,
        dryRun: true,
        envValues: {
          MONGODB_URI: "mongodb://127.0.0.1:27017",
          REDIS_URL: "redis://127.0.0.1:6379",
        },
      },
      root,
    );

    const rootEnv = modifiedFile(plan, ".env");
    expect(rootEnv).toContain("REDIS_URL=redis://127.0.0.1:6379");
    expect(rootEnv).toContain("DOCKER_REDIS_URL=redis://host.docker.internal:6379");
  });

  it("keeps an external Redis URL unchanged for Docker", () => {
    const root = createFixtureWorkspace();
    writeFileSync(path.join(root, ".env"), "REDIS_URL=rediss://default:pass@example.upstash.io:6379\n");

    const plan = planGeneration(
      {
        name: "billing",
        database: "mongodb",
        exposeInDev: true,
        dryRun: true,
        envValues: {
          MONGODB_URI: "mongodb://127.0.0.1:27017",
          REDIS_URL: "rediss://default:pass@example.upstash.io:6379",
        },
      },
      root,
    );

    const rootEnv = modifiedFile(plan, ".env");
    expect(rootEnv).toContain("REDIS_URL=rediss://default:pass@example.upstash.io:6379");
    expect(rootEnv).toContain("DOCKER_REDIS_URL=rediss://default:pass@example.upstash.io:6379");
    expect(
      readEnvValueFromContent(
        "REDIS_URL=rediss://default:pass@example.upstash.io:6379\n",
        "REDIS_URL",
      ),
    ).toBe("rediss://default:pass@example.upstash.io:6379");
  });
});

describe("database prompt", () => {
  it("asks every service which database it should use", async () => {
    const prompts: string[] = [];
    const answers = ["2"];
    let index = 0;

    const database = await promptDatabase(async (question) => {
      prompts.push(question);
      return answers[index++] ?? "";
    });

    expect(database).toBe("prisma");
    expect(prompts[0]).toContain("Which database do you want?");
    expect(prompts[0]).toContain("1. MongoDB (Mongoose)");
    expect(prompts[0]).toContain("2. PostgreSQL (Prisma)");
    expect(prompts[0]).not.toContain("Auth");
  });

  it("retries empty and invalid answers", async () => {
    const answers = ["", "maybe", "1"];
    let index = 0;

    const database = await promptDatabase(async () => answers[index++] ?? "");

    expect(database).toBe("mongodb");
    expect(index).toBe(3);
  });
});

describe("generateService", () => {
  it("writes files, updates the workspace, and runs verification steps", () => {
    const root = createFixtureWorkspace();
    const commands: string[][] = [];
    const logs: string[] = [];

    const result = generateService(
      { name: "billing", database: "mongodb", exposeInDev: true, dryRun: false },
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
    expect(existsSync(path.join(root, "apps/services/billing-service/src/lib/redis.ts"))).toBe(
      true,
    );
    expect(existsSync(path.join(root, "apps/services/billing-service/src/lib/cache.ts"))).toBe(
      true,
    );
    expect(existsSync(path.join(root, "apps/services/billing-service/tests/health.test.ts"))).toBe(
      true,
    );

    const routeIndex = readFileSync(
      path.join(root, "apps/services/billing-service/src/routes/index.ts"),
      "utf8",
    );
    const appSource = readFileSync(
      path.join(root, "apps/services/billing-service/src/app.ts"),
      "utf8",
    );
    expect(appSource).toContain('app.use("/api/v1/billing", billingRouter);');
    expect(routeIndex).toContain("export const apiRouter = Router();");
    expect(routeIndex).not.toContain("authRouter");
    expect(existsSync(path.join(root, "apps/services/billing-service/src/lib/jwt.ts"))).toBe(false);

    const registry = readJson<{
      services: Array<{
        name: string;
        port: number;
        databaseProvider?: string;
        hasRedis?: boolean;
      }>;
    }>(root, "service-registry.json");
    const service = registry.services.find((entry) => entry.name === "billing-service");
    expect(service?.port).toBe(4004);
    expect(service?.databaseProvider).toBe("mongodb");
    expect(service?.hasRedis).toBe(true);

    const rootPackageJson = readJson<{ scripts: Record<string, string> }>(root, "package.json");
    expect(rootPackageJson.scripts["dev:billing"]).toBe(
      "node scripts/show-service-urls.mjs billing && npm run dev --workspace @microservice-scapfold/billing-service",
    );

    const compose = readFileSync(path.join(root, "docker-compose.yml"), "utf8");
    expect(compose).toContain("billing-service:");
    expect(compose).toContain("BILLING_SERVICE_URL: http://billing-service:4004");
    expect(compose).toContain("REDIS_URL: ${DOCKER_REDIS_URL:-${REDIS_URL:-redis://redis:6379}}");
    expect(compose).toContain("      redis:\n        condition: service_healthy");

    expect(commands.map((args) => args.join(" "))).toEqual([
      "install --no-audit --no-fund",
      "run build:packages",
      "run typecheck --workspace @microservice-scapfold/billing-service",
      "run build --workspace @microservice-scapfold/billing-service",
      "run test --workspace @microservice-scapfold/billing-service",
    ]);

    expect(logs.join("\n")).toContain("Created billing-service.");
    expect(logs.join("\n")).toContain("redis:     required");
  });

  it("generates the Prisma client before typechecking any Prisma service", () => {
    const root = createFixtureWorkspace();
    const commands: string[][] = [];

    const result = generateService(
      { name: "orders", database: "prisma", exposeInDev: true, dryRun: false },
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
      "npx prisma generate --schema=apps/services/orders-service/prisma/schema.prisma",
      "run build:packages",
      "run typecheck --workspace @microservice-scapfold/orders-service",
      "run build --workspace @microservice-scapfold/orders-service",
      "run test --workspace @microservice-scapfold/orders-service",
    ]);

    const manifest = readJson<{ scripts: Record<string, string> }>(
      root,
      "apps/services/orders-service/package.json",
    );
    expect(manifest.scripts.postinstall).toBe("prisma generate");
  });

  it("prints a colorful Prisma checklist and a yellow CREATE DATABASE hint", () => {
    const root = createFixtureWorkspace();
    const logs: string[] = [];
    const tryCommands: string[][] = [];

    const result = generateService(
      { name: "orders", database: "prisma", exposeInDev: true, dryRun: false },
      {
        cwd: root,
        runCommand: () => undefined,
        tryRunCommand: (args) => {
          tryCommands.push(args);
          return {
            output: 'Error: P1003: Database "microservice_scapfold_orders" does not exist.',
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
    expect(tryCommands.map((args) => args.join(" "))).toEqual([
      "npx prisma db push --schema=prisma/schema.prisma",
    ]);
    expect(output).toContain("\u001b[32m✅ orders-service generated with Prisma");
    expect(output).toContain("\u001b[33m📦 Prisma Setup - Do these steps:");
    expect(output).toContain("\u001b[36mdocker ps");
    expect(output).toContain(
      '\u001b[33m  docker exec -it my-postgres psql -U postgres -c "CREATE DATABASE microservice_scapfold_orders;"',
    );
    expect(plain).toContain("CREATE DATABASE microservice_scapfold_orders;");
    expect(plain).toContain(
      "npx prisma db push --schema=apps/services/orders-service/prisma/schema.prisma",
    );
  });

  it("rolls back and reports a failed prisma generate step", () => {
    const root = createFixtureWorkspace();
    const registryBefore = readFileSync(path.join(root, "service-registry.json"), "utf8");
    const logs: string[] = [];

    expect(() =>
      generateService(
        { name: "orders", database: "prisma", exposeInDev: true, dryRun: false },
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
    expect(existsSync(path.join(root, "apps/services/orders-service"))).toBe(false);
  });

  it("changes nothing on a dry run", () => {
    const root = createFixtureWorkspace();
    const commands: string[][] = [];
    const logs: string[] = [];
    const registryBefore = readFileSync(path.join(root, "service-registry.json"), "utf8");

    const result = generateService(
      { name: "billing", database: "mongodb", exposeInDev: true, dryRun: true },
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

    expect(() =>
      generateService(
        { name: "billing", database: "mongodb", exposeInDev: true, dryRun: false },
        {
          cwd: root,
          runCommand: (args) => {
            if (args[1] === "typecheck") {
              throw new Error("boom");
            }
          },
        },
      ),
    ).toThrow("boom");

    expect(readFileSync(path.join(root, "service-registry.json"), "utf8")).toBe(registryBefore);
    expect(existsSync(path.join(root, "apps/services/billing-service"))).toBe(false);
  });
});

describe("generate command", () => {
  it("runs a dry run through the CLI", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "billing", "--db", "mongodb", "--dry-run"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("Service plan for billing-service");
    expect(stdoutText(capture)).toContain("port:      4004");
    expect(stdoutText(capture)).toContain("database:  MongoDB (Mongoose)");
    expect(stdoutText(capture)).toContain("redis:     required");
    expect(stdoutText(capture)).toContain("Dry run: would create");
  });

  it("generates without verification when --no-verify is given", async () => {
    const root = createFixtureWorkspace();
    const first = createCapturedIo();

    const firstExit = await run({
      argv: ["generate", "billing", "--db", "mongodb", "--no-verify"],
      cwd: root,
      io: first.io,
    });

    expect(firstExit).toBe(0);
    expect(stdoutText(first)).toContain("Created billing-service.");

    const second = createCapturedIo();
    const secondExit = await run({
      argv: ["generate", "billing", "--db", "mongodb", "--no-verify"],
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

  it("accepts an explicit database choice for any service", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "service", "orders", "--db", "prisma", "--dry-run"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("database:  PostgreSQL (Prisma)");
  });

  it("requires an explicit database choice when not interactive", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "service", "orders", "--dry-run"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("--db mongodb or --db prisma");
  });

  it("rejects an unknown database choice", async () => {
    const root = createFixtureWorkspace();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["generate", "service", "orders", "--db", "sqlite", "--dry-run"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("Choose one of: mongodb, prisma");
  });
});
