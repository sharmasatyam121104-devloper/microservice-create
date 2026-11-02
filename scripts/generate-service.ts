import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  serviceRegistryFileName,
  serviceRegistrySchema,
  type RegisteredService,
  type ServiceRegistry,
} from "../packages/config/src/service-registry.js";
import { findWorkspaceRoot } from "../packages/config/src/workspace.js";

interface GenerateOptions {
  name?: string;
  port?: number;
  hasDatabase: boolean;
  exposeInDev: boolean;
  dryRun: boolean;
  help: boolean;
}

interface TemplateFile {
  template: string;
  output: string;
  databaseOnly?: boolean;
}

const workspaceRoot = findWorkspaceRoot(process.cwd());
const templateRoot = path.join(workspaceRoot, "scripts", "templates", "service");
const registryPath = path.join(workspaceRoot, serviceRegistryFileName);
const rootPackageJsonPath = path.join(workspaceRoot, "package.json");
const rootEnvExamplePath = path.join(workspaceRoot, ".env.example");
const composePath = path.join(workspaceRoot, "docker-compose.yml");
const composeDevPath = path.join(workspaceRoot, "docker-compose.dev.yml");

const templateFiles: TemplateFile[] = [
  { template: "package.json.template", output: "package.json" },
  { template: "tsconfig.json.template", output: "tsconfig.json" },
  { template: ".env.example.template", output: ".env.example" },
  { template: "Dockerfile.template", output: "Dockerfile" },
  { template: "README.md.template", output: "README.md" },
  { template: "src/app.ts.template", output: "src/app.ts" },
  { template: "src/server.ts.template", output: "src/server.ts" },
  { template: "src/config/env.ts.template", output: "src/config/env.ts" },
  {
    template: "src/config/database.ts.template",
    output: "src/config/database.ts",
    databaseOnly: true,
  },
  {
    template: "src/middleware/request-id.middleware.ts.template",
    output: "src/middleware/request-id.middleware.ts",
  },
  {
    template: "src/middleware/not-found.middleware.ts.template",
    output: "src/middleware/not-found.middleware.ts",
  },
  {
    template: "src/middleware/error.middleware.ts.template",
    output: "src/middleware/error.middleware.ts",
  },
  { template: "src/routes/index.ts.template", output: "src/routes/index.ts" },
  { template: "src/types/express.d.ts.template", output: "src/types/express.d.ts" },
  {
    template: "src/modules/example/example.controller.ts.template",
    output: "src/modules/example/example.controller.ts",
  },
  {
    template: "src/modules/example/example.model.ts.template",
    output: "src/modules/example/example.model.ts",
    databaseOnly: true,
  },
  {
    template: "src/modules/example/example.repository.ts.template",
    output: "src/modules/example/example.repository.ts",
  },
  {
    template: "src/modules/example/example.routes.ts.template",
    output: "src/modules/example/example.routes.ts",
  },
  {
    template: "src/modules/example/example.schema.ts.template",
    output: "src/modules/example/example.schema.ts",
  },
  {
    template: "src/modules/example/example.service.ts.template",
    output: "src/modules/example/example.service.ts",
  },
  {
    template: "src/modules/example/example.types.ts.template",
    output: "src/modules/example/example.types.ts",
  },
  { template: "tests/health.test.ts.template", output: "tests/health.test.ts" },
  { template: "tests/examples.test.ts.template", output: "tests/examples.test.ts" },
];

function printHelp(): void {
  console.log(`Usage: npm run generate:service -- <name> [options]

Creates a service, registers it in service-registry.json, the API Gateway,
Docker Compose, the npm workspace scripts, and local environment examples.

Options:
  --port <number>      Use a specific port from the configured range
  --no-database        Generate a stateless service with an in-memory repository
  --no-dev-expose      Do not publish the service port in docker-compose.dev.yml
  --dry-run            Validate and print the plan without changing files
  -h, --help           Show this help

Example:
  npm run generate:service -- notification
  npm run generate:service -- billing --port 4005
  npm run generate:service -- audit --no-database`);
}

function parseArguments(argv: string[]): GenerateOptions {
  const npmPortFlag = process.env.npm_config_port;
  const options: GenerateOptions = {
    hasDatabase: process.env.npm_config_database !== "",
    exposeInDev: process.env.npm_config_dev_expose !== "",
    dryRun: process.env.npm_config_dry_run === "true",
    help: false,
  };
  const positional: string[] = [];
  let pendingPortFromNpm = npmPortFlag === "true" || npmPortFlag === "";

  if (npmPortFlag && /^\d+$/.test(npmPortFlag)) {
    options.port = Number(npmPortFlag);
    pendingPortFromNpm = false;
  }

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "-h" || argument === "--help") {
      options.help = true;
      continue;
    }

    if (argument === "--no-database") {
      options.hasDatabase = false;
      continue;
    }

    if (argument === "--no-dev-expose") {
      options.exposeInDev = false;
      continue;
    }

    if (argument === "--dry-run") {
      options.dryRun = true;
      continue;
    }

    if (argument === "--port" || argument.startsWith("--port=")) {
      const rawValue = argument === "--port" ? argv[index + 1] : argument.split("=")[1];

      if (!rawValue || rawValue.startsWith("--")) {
        throw new Error("--port requires a numeric value.");
      }

      const port = Number(rawValue);

      if (!Number.isInteger(port)) {
        throw new Error(`Invalid port "${rawValue}".`);
      }

      options.port = port;

      if (argument === "--port") {
        index += 1;
      }

      continue;
    }

    if (pendingPortFromNpm && /^\d+$/.test(argument) && options.port === undefined) {
      options.port = Number(argument);
      pendingPortFromNpm = false;
      continue;
    }

    if (argument.startsWith("-")) {
      throw new Error(`Unknown option "${argument}".`);
    }

    positional.push(argument);
  }

  if (pendingPortFromNpm) {
    throw new Error("--port requires a numeric value.");
  }

  if (options.help) {
    return options;
  }

  if (positional.length !== 1) {
    throw new Error("Provide exactly one service name. Use --help for usage.");
  }

  options.name = positional[0];
  return options;
}

function toPascalCase(value: string): string {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function toLowerCamelCase(value: string): string {
  const pascalValue = toPascalCase(value);
  return pascalValue.charAt(0).toLowerCase() + pascalValue.slice(1);
}

function toUpperSnakeCase(value: string): string {
  return value.replaceAll("-", "_").toUpperCase();
}

function serviceShortName(service: RegisteredService): string {
  return service.type === "gateway"
    ? "gateway"
    : service.name.endsWith("-service")
      ? service.name.slice(0, -"-service".length)
      : service.name;
}

function normalizeServiceName(input: string): {
  name: string;
  baseName: string;
  slug: string;
  packageName: string;
  directory: string;
  routePrefix: string;
  envKey: string;
  databaseName: string;
} {
  const normalizedInput = input.trim().toLowerCase();

  if (!/^[a-z][a-z0-9-]*$/.test(normalizedInput)) {
    throw new Error(
      "Service names must start with a letter and contain only lowercase letters, numbers, and hyphens.",
    );
  }

  const baseName = normalizedInput.endsWith("-service")
    ? normalizedInput.slice(0, -"-service".length)
    : normalizedInput;

  if (!baseName || baseName.endsWith("-")) {
    throw new Error("Service name must include a name before the -service suffix.");
  }

  const name = `${baseName}-service`;

  return {
    name,
    baseName,
    slug: baseName,
    packageName: `@microservice-scapfold/${name}`,
    directory: `apps/services/${name}`,
    routePrefix: `/api/v1/${baseName}`,
    envKey: `${toUpperSnakeCase(name)}_URL`,
    databaseName: `microservice_scapfold_${baseName.replaceAll("-", "_")}`,
  };
}

function selectedPort(registry: ServiceRegistry, requestedPort: number | undefined): number {
  const { start, assignmentStart, end } = registry.portRange;
  const usedPorts = new Set(registry.services.map((service) => service.port));

  if (requestedPort !== undefined) {
    if (requestedPort < start || requestedPort > end) {
      throw new Error(`Port ${requestedPort} is outside the configured range ${start}-${end}.`);
    }

    if (usedPorts.has(requestedPort)) {
      throw new Error(`Port ${requestedPort} is already used by the service registry.`);
    }

    return requestedPort;
  }

  for (let port = assignmentStart; port <= end; port += 1) {
    if (!usedPorts.has(port)) {
      return port;
    }
  }

  throw new Error(
    `No automatically assignable port is available in ${assignmentStart}-${end}. ` +
      "Extend portRange in service-registry.json or pass --port explicitly.",
  );
}

function renderTemplate(
  template: string,
  context: Record<string, string | number | boolean>,
): string {
  let rendered = template;
  const databaseEnabled = context.hasDatabase === true;

  rendered = rendered.replace(
    /\{\{#ifDatabase\}\}([\s\S]*?)\{\{\/ifDatabase\}\}/g,
    (_match, body: string) => (databaseEnabled ? body : ""),
  );
  rendered = rendered.replace(
    /\{\{#unlessDatabase\}\}([\s\S]*?)\{\{\/unlessDatabase\}\}/g,
    (_match, body: string) => (databaseEnabled ? "" : body),
  );

  for (const [key, value] of Object.entries(context)) {
    rendered = rendered.replaceAll(`{{${key}}}`, String(value));
  }

  return rendered;
}

function buildTemplateContext(
  details: ReturnType<typeof normalizeServiceName>,
  port: number,
  hasDatabase: boolean,
  exposeInDev: boolean,
): Record<string, string | number | boolean> {
  return {
    serviceName: details.name,
    slug: details.slug,
    shortName: details.baseName,
    packageName: details.packageName,
    directory: details.directory,
    routePrefix: details.routePrefix,
    envKey: details.envKey,
    databaseName: details.databaseName,
    port,
    hasDatabase,
    exposeInDev,
    pascalName: toPascalCase(details.baseName),
    camelName: toLowerCamelCase(details.baseName),
  };
}

function replaceMarkedBlocks(
  source: string,
  blockName: string,
  replacement: string,
  filePath: string,
): string {
  const beginToken = `# BEGIN ${blockName}`;
  const endToken = `# END ${blockName}`;
  const pieces: string[] = [];
  let searchFrom = 0;
  let replacementCount = 0;

  while (true) {
    const beginIndex = source.indexOf(beginToken, searchFrom);

    if (beginIndex === -1) {
      break;
    }

    const beginLineStart = source.lastIndexOf("\n", beginIndex) + 1;
    const beginLineEnd = source.indexOf("\n", beginIndex);

    if (beginLineEnd === -1) {
      throw new Error(`Malformed ${beginToken} marker in ${filePath}.`);
    }

    const endIndex = source.indexOf(endToken, beginLineEnd);

    if (endIndex === -1) {
      throw new Error(`Missing ${endToken} marker in ${filePath}.`);
    }

    const endLineStart = source.lastIndexOf("\n", endIndex) + 1;
    const endLineEnd = source.indexOf("\n", endIndex);
    const indent = source.slice(beginLineStart, beginIndex);
    const endLine = source.slice(endLineStart, endLineEnd === -1 ? source.length : endLineEnd);
    const replacementBody = replacement.trim();

    pieces.push(source.slice(searchFrom, beginLineEnd + 1));

    if (replacementBody) {
      const indentedReplacement = replacementBody
        .split("\n")
        .map((line) => (line.length > 0 ? `${indent}${line}` : line))
        .join("\n");
      pieces.push(`${indentedReplacement}\n`);
    }

    pieces.push(endLine);
    searchFrom = endLineEnd === -1 ? source.length : endLineEnd;
    replacementCount += 1;
  }

  if (replacementCount === 0) {
    throw new Error(`Could not find ${beginToken} in ${filePath}.`);
  }

  pieces.push(source.slice(searchFrom));
  return pieces.join("");
}

function workspaceManifestLines(registry: ServiceRegistry): string[] {
  const serviceManifests = registry.services.map(
    (service) => `COPY ${service.directory}/package.json ${service.directory}/package.json`,
  );
  const packagesDirectory = path.join(workspaceRoot, "packages");
  const packageManifests = readdirSync(packagesDirectory, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() && existsSync(path.join(packagesDirectory, entry.name, "package.json")),
    )
    .map((entry) => `COPY packages/${entry.name}/package.json packages/${entry.name}/package.json`)
    .sort();

  return [...serviceManifests, ...packageManifests];
}

function dockerfilePaths(registry: ServiceRegistry): string[] {
  return registry.services
    .map((service) => path.join(workspaceRoot, service.directory, "Dockerfile"))
    .filter((dockerfilePath) => existsSync(dockerfilePath));
}

function renderGeneratedServiceBlock(service: RegisteredService): string {
  const databaseLines = service.hasDatabase
    ? `    MONGODB_URI: mongodb://mongo:27017/${service.databaseName}\n  depends_on:\n    mongo:\n      condition: service_healthy\n`
    : "";

  return `${service.name}:
  build:
    context: .
    dockerfile: ${service.directory}/Dockerfile
  restart: unless-stopped
  environment:
    <<: *common-environment
    PORT: "${service.port}"
${databaseLines}  networks:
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

function updateComposeFiles(registry: ServiceRegistry): {
  compose: string;
  composeDev: string;
} {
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

  let compose = readFileSync(composePath, "utf8");
  compose = replaceMarkedBlocks(compose, "GENERATED SERVICES", serviceBlocks, composePath);
  compose = replaceMarkedBlocks(
    compose,
    "GENERATED GATEWAY ENVIRONMENT",
    gatewayEnvironment,
    composePath,
  );
  compose = replaceMarkedBlocks(
    compose,
    "GENERATED GATEWAY DEPENDENCIES",
    gatewayDependencies,
    composePath,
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

  let composeDev = readFileSync(composeDevPath, "utf8");
  composeDev = replaceMarkedBlocks(composeDev, "GENERATED DEV SERVICES", devBlocks, composeDevPath);

  return { compose, composeDev };
}

function updateRootScripts(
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
    "dev:all": "node scripts/dev-all.mjs",
    "stop:all": "node scripts/stop-all.mjs",
    build: "npm run build:all",
    "build:all": "npm run build:packages && npm run build --workspaces --if-present",
    typecheck: "npm run typecheck:all",
    "typecheck:all": "npm run build:packages && npm run typecheck --workspaces --if-present",
    test: "npm run test:all",
    "test:all": "npm run build:packages && npm run test --workspaces --if-present",
    "install:all": "npm install --include=dev --no-audit --no-fund",
    "uninstall:all": "node scripts/uninstall-all.mjs",
  };

  scripts["dev"] = managedScripts.dev;

  for (const [name, command] of Object.entries(managedScripts)) {
    if (!scripts[name]) {
      scripts[name] = command;
    }
  }

  for (const service of allServices) {
    scripts[`dev:${serviceShortName(service)}`] = `npm run dev --workspace ${service.packageName}`;
  }

  scripts["build:services"] = allServices
    .map((service) => `npm run build --workspace ${service.packageName}`)
    .join(" && ");

  return `${JSON.stringify({ ...packageJson, scripts }, null, 2)}\n`;
}

function updateRootEnvironmentExample(registry: ServiceRegistry): string {
  const lines = registry.services
    .filter((service) => service.type === "service" && typeof service.envKey === "string")
    .sort((left, right) => left.port - right.port)
    .map((service) => `${service.envKey}=http://127.0.0.1:${service.port}`)
    .join("\n");

  return replaceMarkedBlocks(
    readFileSync(rootEnvExamplePath, "utf8"),
    "GENERATED GATEWAY SERVICE URLS",
    lines,
    rootEnvExamplePath,
  );
}

function runNpm(args: string[], description: string): void {
  console.log(`\n${description}...`);
  const result = spawnSync("npm", args, {
    cwd: workspaceRoot,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    throw new Error(`${description} failed: ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(`${description} failed with exit code ${String(result.status)}.`);
  }
}

function writeFileWithParents(filePath: string, content: string): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

function generate(options: GenerateOptions): void {
  if (!options.name) {
    throw new Error("A service name is required.");
  }

  const details = normalizeServiceName(options.name);
  const registrySource = JSON.parse(readFileSync(registryPath, "utf8")) as unknown;
  const registryResult = serviceRegistrySchema.safeParse(registrySource);

  if (!registryResult.success) {
    const problems = registryResult.error.issues.map((issue) => {
      const location = issue.path.length > 0 ? issue.path.join(".") : "registry";
      return `${location}: ${issue.message}`;
    });
    throw new Error(`Invalid service registry. ${problems.join("; ")}`);
  }

  const registry = registryResult.data;

  if (registry.services.some((service) => service.name === details.name)) {
    throw new Error(`Service "${details.name}" already exists in the registry.`);
  }

  if (
    registry.services.some(
      (service) => service.routePrefix?.toLowerCase() === details.routePrefix.toLowerCase(),
    )
  ) {
    throw new Error(`Route "${details.routePrefix}" is already registered.`);
  }

  if (
    options.hasDatabase &&
    registry.services.some((service) => service.databaseName === details.databaseName)
  ) {
    throw new Error(`Database "${details.databaseName}" is already registered.`);
  }

  const serviceDirectory = path.join(workspaceRoot, details.directory);

  if (existsSync(serviceDirectory)) {
    throw new Error(`Directory "${details.directory}" already exists.`);
  }

  const port = selectedPort(registry, options.port);
  const newService: RegisteredService = {
    name: details.name,
    type: "service",
    packageName: details.packageName,
    directory: details.directory,
    port,
    internalUrl: `http://${details.name}:${port}`,
    routePrefix: details.routePrefix,
    envKey: details.envKey,
    slug: details.slug,
    hasDatabase: options.hasDatabase,
    ...(options.hasDatabase ? { databaseName: details.databaseName } : {}),
    exposeInDev: options.exposeInDev,
    generated: true,
  };
  const updatedRegistryResult = serviceRegistrySchema.safeParse({
    ...registry,
    services: [...registry.services, newService],
  });

  if (!updatedRegistryResult.success) {
    const problems = updatedRegistryResult.error.issues.map((issue) => {
      const location = issue.path.length > 0 ? issue.path.join(".") : "registry";
      return `${location}: ${issue.message}`;
    });
    throw new Error(`Generated registry entry is invalid. ${problems.join("; ")}`);
  }

  const updatedRegistry = updatedRegistryResult.data;
  const context = buildTemplateContext(details, port, options.hasDatabase, options.exposeInDev);
  const generatedFiles = new Map<string, string>();
  const manifestLines = workspaceManifestLines(updatedRegistry).join("\n");

  for (const file of templateFiles) {
    if (file.databaseOnly === true && !options.hasDatabase) {
      continue;
    }

    const templateSource = readFileSync(path.join(templateRoot, file.template), "utf8");
    const outputPath = path.join(serviceDirectory, file.output);
    let renderedTemplate = renderTemplate(templateSource, context);

    if (file.output === "Dockerfile") {
      renderedTemplate = replaceMarkedBlocks(
        renderedTemplate,
        "WORKSPACE MANIFESTS",
        manifestLines,
        outputPath,
      );
    }

    generatedFiles.set(outputPath, renderedTemplate);
  }

  const rootPackageJson = JSON.parse(readFileSync(rootPackageJsonPath, "utf8")) as {
    scripts?: Record<string, string>;
    [key: string]: unknown;
  };
  const composeFiles = updateComposeFiles(updatedRegistry);
  const modifications = new Map<string, string>();

  modifications.set(registryPath, `${JSON.stringify(updatedRegistry, null, 2)}\n`);
  modifications.set(rootPackageJsonPath, updateRootScripts(rootPackageJson, updatedRegistry));
  modifications.set(rootEnvExamplePath, updateRootEnvironmentExample(updatedRegistry));
  modifications.set(composePath, composeFiles.compose);
  modifications.set(composeDevPath, composeFiles.composeDev);

  for (const dockerfilePath of dockerfilePaths(updatedRegistry)) {
    modifications.set(
      dockerfilePath,
      replaceMarkedBlocks(
        readFileSync(dockerfilePath, "utf8"),
        "WORKSPACE MANIFESTS",
        manifestLines,
        dockerfilePath,
      ),
    );
  }

  console.log(`\nService plan for ${details.name}:`);
  console.log(`  directory: ${details.directory}`);
  console.log(`  package:   ${details.packageName}`);
  console.log(`  port:      ${port}`);
  console.log(`  route:     ${details.routePrefix}`);
  console.log(`  database:  ${options.hasDatabase ? details.databaseName : "none"}`);
  console.log(`  dev port:  ${options.exposeInDev ? "published" : "internal only"}`);

  if (options.dryRun) {
    console.log(`\nDry run: would create ${generatedFiles.size} files and update:`);
    for (const filePath of modifications.keys()) {
      console.log(`  ${path.relative(workspaceRoot, filePath)}`);
    }
    console.log("\nNo files were changed.");
    return;
  }

  const originals = new Map<string, string | null>();
  const packageLockPath = path.join(workspaceRoot, "package-lock.json");

  for (const filePath of [...modifications.keys(), packageLockPath]) {
    originals.set(filePath, existsSync(filePath) ? readFileSync(filePath, "utf8") : null);
  }

  const rollback = (): void => {
    for (const [filePath, originalContent] of originals) {
      try {
        if (originalContent === null) {
          rmSync(filePath, { force: true });
        } else {
          writeFileSync(filePath, originalContent, "utf8");
        }
      } catch (error) {
        console.error(`Could not restore ${filePath}: ${String(error)}`);
      }
    }

    try {
      rmSync(serviceDirectory, { recursive: true, force: true });
    } catch (error) {
      console.error(`Could not remove ${serviceDirectory}: ${String(error)}`);
    }

    try {
      runNpm(["install", "--no-audit", "--no-fund"], "Restoring dependencies after rollback");
    } catch (error) {
      console.error(`Dependency restoration failed: ${String(error)}`);
    }
  };

  try {
    for (const [filePath, content] of modifications) {
      writeFileWithParents(filePath, content);
    }

    for (const [filePath, content] of generatedFiles) {
      writeFileWithParents(filePath, content);
    }

    runNpm(["install", "--no-audit", "--no-fund"], "Installing dependencies for the new workspace");
    runNpm(["run", "build:packages"], "Building shared packages");
    runNpm(
      ["run", "typecheck", "--workspace", details.packageName],
      "Typechecking the generated service",
    );
    runNpm(["run", "build", "--workspace", details.packageName], "Building the generated service");
    runNpm(["run", "test", "--workspace", details.packageName], "Testing the generated service");
  } catch (error) {
    console.error("\nGeneration failed. Rolling back changes.");
    rollback();
    throw error;
  }

  console.log(`\nCreated ${details.name}.`);
  console.log(`Next steps:`);
  console.log(`  npm run dev:${details.baseName}`);
  console.log(`  npm run dev:all`);
  console.log(`  npm run stop:all`);
}

function main(): void {
  try {
    const options = parseArguments(process.argv.slice(2));

    if (options.help) {
      printHelp();
      return;
    }

    generate(options);
  } catch (error) {
    console.error(`\nGeneration failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

main();
