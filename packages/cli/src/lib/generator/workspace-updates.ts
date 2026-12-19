import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { RegisteredService, ServiceRegistry } from "@microservice-scapfold/config";
import { serviceShortName } from "./names.js";
import { replaceMarkedBlocks } from "./render.js";

export interface WorkspacePaths {
  readonly root: string;
  readonly registryPath: string;
  readonly rootPackageJsonPath: string;
  readonly rootEnvExamplePath: string;
  readonly composePath: string;
  readonly composeDevPath: string;
}

export function workspaceManifestLines(paths: WorkspacePaths, registry: ServiceRegistry): string[] {
  const serviceManifests = registry.services.map(
    (service) => `COPY ${service.directory}/package.json ${service.directory}/package.json`,
  );
  const packagesDirectory = path.join(paths.root, "packages");
  const packageManifests = readdirSync(packagesDirectory, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() && existsSync(path.join(packagesDirectory, entry.name, "package.json")),
    )
    .map((entry) => `COPY packages/${entry.name}/package.json packages/${entry.name}/package.json`)
    .sort();

  return [...serviceManifests, ...packageManifests];
}

export function dockerfilePaths(paths: WorkspacePaths, registry: ServiceRegistry): string[] {
  return registry.services
    .map((service) => path.join(paths.root, service.directory, "Dockerfile"))
    .filter((dockerfilePath) => existsSync(dockerfilePath));
}

function renderGeneratedServiceBlock(service: RegisteredService): string {
  const hasDatabase = service.hasDatabase === true;
  const hasRedis = service.hasRedis === true;
  const isAuth = service.name === "auth-service";
  const databaseName = service.databaseName ?? `microservice_scapfold_${service.name}`;
  const environmentLines = [
    "    <<: *common-environment",
    `    PORT: "${service.port}"`,
    ...(hasDatabase
      ? [
          service.databaseProvider === "prisma"
            ? `    # DATABASE_URL: \${DATABASE_URL:-postgresql://postgres:postgres@postgres:5432/${databaseName}?schema=public}\n    DATABASE_URL: \${DOCKER_DATABASE_URL:-postgresql://postgres:postgres@postgres:5432/${databaseName}?schema=public}`
            : `    # MONGODB_URI: \${MONGODB_URI:-mongodb://mongo:27017/${databaseName}}\n    MONGODB_URI: \${DOCKER_MONGODB_URI:-mongodb://mongo:27017/${databaseName}}`,
        ]
      : []),
    ...(hasRedis
      ? [
          "    # REDIS_URL: ${REDIS_URL:-redis://redis:6379}",
          "    REDIS_URL: ${DOCKER_REDIS_URL:-redis://redis:6379}",
        ]
      : []),
    ...(isAuth
      ? [
          "    JWT_SECRET: ${JWT_SECRET:?JWT_SECRET must be set in the root .env}",
          "    JWT_EXPIRES_IN: ${JWT_EXPIRES_IN:-900}",
          "    REFRESH_TOKEN_EXPIRES_IN: ${REFRESH_TOKEN_EXPIRES_IN:-604800}",
          "    BCRYPT_SALT_ROUNDS: ${BCRYPT_SALT_ROUNDS:-10}",
          "    COOKIE_DOMAIN: ${COOKIE_DOMAIN:-localhost}",
        ]
      : []),
  ].join("\n");
  const dependencyLines = [
    ...(hasDatabase
      ? [
          `    ${service.databaseProvider === "prisma" ? "postgres" : "mongo"}:`,
          "      condition: service_healthy",
        ]
      : []),
    ...(hasRedis ? ["    redis:", "      condition: service_healthy"] : []),
  ];
  const dependsOnBlock =
    dependencyLines.length > 0 ? `  depends_on:\n${dependencyLines.join("\n")}\n` : "";

  const prismaCommand =
    service.databaseProvider === "prisma"
      ? `\n  command: sh -c "npx prisma migrate deploy --schema=${service.directory}/prisma/schema.prisma && npm run start --workspace ${service.packageName}"`
      : "";

  return `${service.name}:
  build:
    context: .
    dockerfile: ${service.directory}/Dockerfile
  restart: unless-stopped${prismaCommand}
  environment:
${environmentLines}
${dependsOnBlock}  networks:
    - backend
  healthcheck:
    test:
      [
        "CMD",
        "node",
        "-e",
        "fetch('http://127.0.0.1:${service.port}/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))",
      ]
    interval: 15s
    timeout: 5s
    retries: 5
    start_period: 15s`;
}

export function updateComposeFiles(
  paths: WorkspacePaths,
  registry: ServiceRegistry,
): { compose: string; composeDev: string } {
  const generatedServices = registry.services.filter(
    (service) => service.type === "service" && service.generated === true,
  );
  const serviceBlocks = generatedServices.map(renderGeneratedServiceBlock).join("\n\n");
  const gatewayEnvironment = generatedServices
    .map((service) => `${service.envKey}: ${service.internalUrl}`)
    .join("\n");
  const gatewayDependencies = generatedServices
    .map((service) => `${service.name}:\n  condition: service_healthy`)
    .join("\n");

  let compose = readFileSync(paths.composePath, "utf8");
  compose = replaceMarkedBlocks(compose, "GENERATED SERVICES", serviceBlocks, paths.composePath);
  compose = replaceMarkedBlocks(
    compose,
    "GENERATED GATEWAY ENVIRONMENT",
    gatewayEnvironment,
    paths.composePath,
  );
  compose = replaceMarkedBlocks(
    compose,
    "GENERATED GATEWAY DEPENDENCIES",
    gatewayDependencies,
    paths.composePath,
  );

  const devBlocks = generatedServices
    .filter((service) => service.exposeInDev === true)
    .map(
      (service) => `${service.name}:
  environment:
    NODE_ENV: development
    LOG_LEVEL: debug
  ports:
    - "${service.port}:${service.port}"`,
    )
    .join("\n\n");

  let composeDev = readFileSync(paths.composeDevPath, "utf8");
  composeDev = replaceMarkedBlocks(
    composeDev,
    "GENERATED DEV SERVICES",
    devBlocks,
    paths.composeDevPath,
  );

  return { compose, composeDev };
}

export function updateRootScripts(
  paths: WorkspacePaths,
  packageJson: {
    scripts?: Record<string, string>;
    [key: string]: unknown;
  },
  registry: ServiceRegistry,
): string {
  const gateway = registry.services.find((service) => service.type === "gateway");

  if (!gateway) {
    throw new Error("The service registry does not contain a gateway.");
  }

  const services = registry.services.filter((service) => service.type === "service");
  const allServices = [gateway, ...services];
  const scripts = { ...(packageJson.scripts ?? {}) };
  const managedScripts = {
    dev: "npm run dev:all",
    "dev:all": "node scripts/show-service-urls.mjs all && node scripts/dev-all.mjs",
    "stop:all": "node scripts/stop-all.mjs",
    build: "npm run build:all",
    "build:all": "npm run build:packages && npm run build --workspaces --if-present",
    typecheck: "npm run typecheck:all",
    "typecheck:all": "npm run build:packages && npm run typecheck --workspaces --if-present",
    test: "npm run test:all",
    "test:all": "npm run build:packages && npm run test --workspaces --if-present -- --passWithNoTests",
    "install:all": "npm install --include=dev --no-audit --no-fund",
    "uninstall:all": "node scripts/uninstall-all.mjs",
    msc: "node packages/cli/dist/bin.js",
    validate: "node packages/cli/dist/bin.js validate",
    doctor: "node packages/cli/dist/bin.js doctor",
  };

  scripts["dev"] = managedScripts.dev;
  scripts["dev:all"] = managedScripts["dev:all"];

  for (const [name, command] of Object.entries(managedScripts)) {
    if (!scripts[name]) {
      scripts[name] = command;
    }
  }

  for (const service of allServices) {
    const shortName = serviceShortName(service);
    scripts[`dev:${shortName}`] =
      `node scripts/show-service-urls.mjs ${shortName} && npm run dev --workspace ${service.packageName}`;
  }

  const managedDevKeys = new Set(allServices.map((service) => `dev:${serviceShortName(service)}`));

  for (const key of Object.keys(scripts)) {
    if (key.startsWith("dev:") && key !== "dev:all" && !managedDevKeys.has(key)) {
      const command = scripts[key];

      if (typeof command === "string" && command.includes("npm run dev --workspace ")) {
        delete scripts[key];
      }
    }
  }

  scripts["build:services"] = allServices
    .map((service) => `npm run build --workspace ${service.packageName}`)
    .join(" && ");

  return `${JSON.stringify({ ...packageJson, scripts }, null, 2)}\n`;
}

export function updateRootEnvironmentExample(
  paths: WorkspacePaths,
  registry: ServiceRegistry,
): string {
  const lines = registry.services
    .filter((service) => service.type === "service" && typeof service.envKey === "string")
    .sort((left, right) => left.port - right.port)
    .map((service) => `${service.envKey}=http://127.0.0.1:${service.port}`)
    .join("\n");

  return replaceMarkedBlocks(
    readFileSync(paths.rootEnvExamplePath, "utf8"),
    "GENERATED GATEWAY SERVICE URLS",
    lines,
    paths.rootEnvExamplePath,
  );
}

export function readRootPackageJson(paths: WorkspacePaths): {
  scripts?: Record<string, string>;
  [key: string]: unknown;
} {
  return JSON.parse(readFileSync(paths.rootPackageJsonPath, "utf8")) as {
    scripts?: Record<string, string>;
    [key: string]: unknown;
  };
}
