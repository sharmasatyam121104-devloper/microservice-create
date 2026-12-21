import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  serviceRegistryFileName,
  serviceRegistrySchema,
  findWorkspaceRoot,
  type RegisteredService,
  type ServiceRegistry,
} from "@microservice-scapfold/config";
import type { DatabaseProvider, DatabaseVariant } from "./auth-database.js";
import {
  isAuthServiceName,
  normalizeServiceName,
  serviceDatabaseName,
  toDatabaseIdentifier,
  type ServiceNameDetails,
} from "./names.js";
import {
  dockerEnvKeyFor,
  dockerRedisUrl,
  generateJwtSecret,
  isUsableJwtSecret,
  readEnvValueFromContent,
  readJwtSecretFromContent,
  removeEnvKey,
  splitDatabaseFromUrl,
  upsertEnvContent,
  withDatabaseName,
  type EnvPromptValues,
  type EnvUrlKey,
} from "./env-prompts.js";
import {
  buildModuleContext,
  buildTemplateContext,
  renderTemplate,
  replaceMarkedBlocks,
} from "./render.js";
import { resolveTemplateRoot, serviceTemplateFilesFor } from "./templates.js";
import {
  dockerServiceEnvKey,
  dockerfilePaths,
  readRootPackageJson,
  updateComposeFiles,
  updateRootEnvironmentExample,
  updateRootScripts,
  workspaceManifestLines,
  type WorkspacePaths,
} from "./workspace-updates.js";

export interface GenerateServiceInput {
  readonly name: string;
  readonly port?: number;
  readonly database: DatabaseProvider;
  readonly exposeInDev: boolean;
  readonly dryRun: boolean;
  readonly skipNpm?: boolean;
  readonly envValues?: EnvPromptValues;
  readonly databaseName?: string;
  readonly databaseBase?: string;
}

export interface GenerationPlan {
  readonly paths: WorkspacePaths;
  readonly details: ServiceNameDetails;
  readonly port: number;
  readonly database: DatabaseProvider;
  readonly exposeInDev: boolean;
  readonly auth: boolean;
  readonly serviceDirectory: string;
  readonly registry: ServiceRegistry;
  readonly databaseUrl?: string;
  readonly jwtSecretGenerated: boolean;
  readonly generatedFiles: ReadonlyMap<string, string>;
  readonly modifications: ReadonlyMap<string, string>;
}

export function resolveWorkspacePaths(cwd: string): WorkspacePaths {
  const root = findWorkspaceRoot(cwd);

  return {
    root,
    registryPath: path.join(root, serviceRegistryFileName),
    rootPackageJsonPath: path.join(root, "package.json"),
    rootEnvExamplePath: path.join(root, ".env.example"),
    composePath: path.join(root, "docker-compose.yml"),
    composeDevPath: path.join(root, "docker-compose.dev.yml"),
  };
}

function formatRegistryProblems(
  prefix: string,
  issues: readonly { path: PropertyKey[]; message: string }[],
): string {
  const problems = issues.map((issue) => {
    const location = issue.path.length > 0 ? issue.path.join(".") : "registry";
    return `${location}: ${issue.message}`;
  });

  return `${prefix} ${problems.join("; ")}`;
}

export function loadRegistry(registryPath: string): ServiceRegistry {
  if (!existsSync(registryPath)) {
    throw new Error(`Service registry was not found at "${registryPath}".`);
  }

  let registrySource: unknown;

  try {
    registrySource = JSON.parse(readFileSync(registryPath, "utf8")) as unknown;
  } catch (error) {
    throw new Error(
      `Could not parse service registry at "${registryPath}": ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }

  const result = serviceRegistrySchema.safeParse(registrySource);

  if (!result.success) {
    throw new Error(formatRegistryProblems("Invalid service registry.", result.error.issues));
  }

  return result.data;
}

function selectedPort(registry: ServiceRegistry, requestedPort: number | undefined): number {
  const { start, assignmentStart, end } = registry.portRange;
  const usedPorts = new Set(registry.services.map((service) => service.port));

  if (requestedPort !== undefined) {
    if (!Number.isInteger(requestedPort)) {
      throw new Error(`Port "${String(requestedPort)}" must be an integer.`);
    }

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

export function planGeneration(input: GenerateServiceInput, cwd: string): GenerationPlan {
  const paths = resolveWorkspacePaths(cwd);
  const registry = loadRegistry(paths.registryPath);
  const baseDetails = normalizeServiceName(input.name);
  const databaseBase = toDatabaseIdentifier(
    input.databaseBase ?? registry.databaseBase ?? "microservice_scapfold",
  );
  const details = normalizeServiceName(
    input.name,
    input.databaseName ?? serviceDatabaseName(databaseBase, baseDetails.baseName),
  );
  const auth = isAuthServiceName(input.name);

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

  if (registry.services.some((service) => service.databaseName === details.databaseName)) {
    throw new Error(`Database "${details.databaseName}" is already registered.`);
  }

  const serviceDirectory = path.join(paths.root, details.directory);

  if (existsSync(serviceDirectory)) {
    throw new Error(`Directory "${details.directory}" already exists.`);
  }

  const port = selectedPort(registry, input.port);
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
    hasDatabase: true,
    databaseName: details.databaseName,
    databaseProvider: input.database,
    hasRedis: true,
    exposeInDev: input.exposeInDev,
    generated: true,
  };

  const updatedRegistryResult = serviceRegistrySchema.safeParse({
    ...registry,
    databaseBase,
    services: [...registry.services, newService],
  });

  if (!updatedRegistryResult.success) {
    throw new Error(
      formatRegistryProblems(
        "Generated registry entry is invalid.",
        updatedRegistryResult.error.issues,
      ),
    );
  }

  const updatedRegistry = updatedRegistryResult.data;
  const databaseVariant: DatabaseVariant = input.database;
  const context = buildTemplateContext(details, port, input.database, input.exposeInDev);
  const generatedFiles = new Map<string, string>();
  const manifestLines = workspaceManifestLines(paths, updatedRegistry).join("\n");

  for (const file of serviceTemplateFilesFor(auth)) {
    if (file.databaseVariants !== undefined && !file.databaseVariants.includes(databaseVariant)) {
      continue;
    }

    const templateSource = readFileSync(
      path.join(resolveTemplateRoot(file.root), file.template),
      "utf8",
    );
    const renderContext =
      file.moduleContext !== undefined
        ? { ...context, ...buildModuleContext(file.moduleContext) }
        : context;
    const outputPath = path.join(serviceDirectory, renderTemplate(file.output, renderContext));
    let renderedTemplate = renderTemplate(templateSource, renderContext);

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

  const rootPackageJson = readRootPackageJson(paths);
  const composeFiles = updateComposeFiles(paths, updatedRegistry);
  const modifications = new Map<string, string>();

  modifications.set(paths.registryPath, `${JSON.stringify(updatedRegistry, null, 2)}\n`);
  modifications.set(
    paths.rootPackageJsonPath,
    updateRootScripts(paths, rootPackageJson, updatedRegistry),
  );
  modifications.set(paths.rootEnvExamplePath, updateRootEnvironmentExample(paths, updatedRegistry));
  modifications.set(paths.composePath, composeFiles.compose);
  modifications.set(paths.composeDevPath, composeFiles.composeDev);

  if (input.envValues) {
    const rootEnvPath = path.join(paths.root, ".env");
    if (existsSync(rootEnvPath)) {
      let rootEnv = readFileSync(rootEnvPath, "utf8");

      for (const [key, value] of Object.entries(input.envValues)) {
        if (!value) continue;
        const envKey = key as EnvUrlKey;

        if (envKey === "REDIS_URL") {
          rootEnv = upsertEnvContent(rootEnv, envKey, value);
          rootEnv = upsertEnvContent(rootEnv, "DOCKER_REDIS_URL", dockerRedisUrl(value));
          rootEnv = removeEnvKey(rootEnv, `${String(envKey)}_LOCAL`);
          continue;
        }

        rootEnv = upsertEnvContent(rootEnv, envKey, splitDatabaseFromUrl(value).serverUrl);
        rootEnv = removeEnvKey(rootEnv, `${String(envKey)}_LOCAL`);

        const serviceDockerKey = dockerServiceEnvKey(newService, envKey);
        const genericDockerValue = readEnvValueFromContent(rootEnv, dockerEnvKeyFor(envKey));

        if (genericDockerValue) {
          const dockerServerUrl = splitDatabaseFromUrl(genericDockerValue).serverUrl;
          rootEnv = upsertEnvContent(
            rootEnv,
            serviceDockerKey,
            withDatabaseName(envKey, dockerServerUrl, details.databaseName),
          );
        } else {
          rootEnv = removeEnvKey(rootEnv, serviceDockerKey);
        }
      }

      modifications.set(rootEnvPath, rootEnv);
    }

    const serviceEnvPath = path.join(serviceDirectory, ".env");
    const serviceEnv = generatedFiles.get(serviceEnvPath);
    if (serviceEnv) {
      let next = serviceEnv;
      for (const [key, value] of Object.entries(input.envValues)) {
        if (value) {
          next = upsertEnvContent(next, key as EnvUrlKey, value);
        }
      }
      generatedFiles.set(serviceEnvPath, next);
    }
  }

  let jwtSecretGenerated = false;

  if (auth) {
    const rootEnvPath = path.join(paths.root, ".env");
    const serviceEnvPath = path.join(serviceDirectory, ".env");
    const serviceEnv = generatedFiles.get(serviceEnvPath);
    const rootEnv =
      modifications.get(rootEnvPath) ??
      (existsSync(rootEnvPath) ? readFileSync(rootEnvPath, "utf8") : undefined);
    const existingSecret = rootEnv !== undefined ? readJwtSecretFromContent(rootEnv) : undefined;
    const secret = isUsableJwtSecret(existingSecret) ? existingSecret : generateJwtSecret();
    jwtSecretGenerated = !isUsableJwtSecret(existingSecret);

    if (jwtSecretGenerated) {
      modifications.set(
        rootEnvPath,
        rootEnv !== undefined
          ? upsertEnvContent(rootEnv, "JWT_SECRET", secret)
          : `JWT_SECRET=${secret}\n`,
      );
    }

    if (serviceEnv !== undefined) {
      generatedFiles.set(serviceEnvPath, upsertEnvContent(serviceEnv, "JWT_SECRET", secret));
    }
  }

  for (const dockerfilePath of dockerfilePaths(paths, updatedRegistry)) {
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

  return {
    paths,
    details,
    port,
    database: input.database,
    exposeInDev: input.exposeInDev,
    auth,
    serviceDirectory,
    registry: updatedRegistry,
    databaseUrl: input.envValues?.[input.database === "mongodb" ? "MONGODB_URI" : "DATABASE_URL"],
    jwtSecretGenerated,
    generatedFiles,
    modifications,
  };
}
