import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import {
  serviceRegistrySchema,
  type RegisteredService,
  type ServiceRegistry,
} from "@microservice-scapfold/config";
import {
  disableAppDatabase,
  disableEnvDatabase,
  disableEnvExampleDatabase,
  disableHealthTestDatabase,
  disablePackageDatabase,
  disableReadmeDatabase,
  disableServerDatabase,
  enableAppDatabase,
  enableEnvDatabase,
  enableEnvExampleDatabase,
  enableHealthTestDatabase,
  enablePackageDatabase,
  enableReadmeDatabase,
  enableServerDatabase,
} from "./database-toggle.js";
import { serviceShortName, toDatabaseIdentifier, toLowerCamelCase, toPascalCase } from "./names.js";
import { loadRegistry, resolveWorkspacePaths } from "./plan.js";
import { buildModuleContext, renderTemplate, replaceMarkedBlocks } from "./render.js";
import { resolveTemplateRoot } from "./templates.js";
import {
  dockerfilePaths,
  updateComposeFiles,
  updateRootEnvironmentExample,
  updateRootScripts,
  workspaceManifestLines,
  type WorkspacePaths,
} from "./workspace-updates.js";

export const artifactTypes = [
  "service",
  "module",
  "controller",
  "repository",
  "validator",
  "middleware",
  "test",
  "database",
] as const;

export type ArtifactType = (typeof artifactTypes)[number];

export interface ArtifactInput {
  readonly type: ArtifactType;
  readonly name: string;
  readonly service?: string;
  readonly removal: boolean;
  readonly dryRun: boolean;
  readonly skipVerify?: boolean;
}

export interface CommandStep {
  readonly args: string[];
  readonly description: string;
}

export interface ArtifactPlan {
  readonly paths: WorkspacePaths;
  readonly type: ArtifactType;
  readonly removal: boolean;
  readonly targetService: RegisteredService;
  readonly registry: ServiceRegistry;
  readonly serviceDirectory: string;
  readonly subject: string;
  readonly mountPath?: string;
  readonly databaseName?: string;
  readonly generatedFiles: ReadonlyMap<string, string>;
  readonly modifications: ReadonlyMap<string, string>;
  readonly deletedPaths: readonly string[];
  readonly deletedDirectories: readonly string[];
  readonly npmSteps: readonly CommandStep[];
  readonly verifySteps: readonly CommandStep[];
  readonly notes: readonly string[];
}

interface PlanShell {
  readonly generatedFiles: Map<string, string>;
  readonly modifications: Map<string, string>;
  readonly deletedPaths: string[];
  readonly deletedDirectories: string[];
  readonly npmSteps: CommandStep[];
  readonly verifySteps: CommandStep[];
  readonly notes: string[];
  mountPath?: string;
  databaseName?: string;
}

const installStep: CommandStep = {
  args: ["install", "--no-audit", "--no-fund"],
  description: "Installing dependencies",
};

const typecheckStep = (packageName: string): CommandStep => ({
  args: ["run", "typecheck", "--workspace", packageName],
  description: "Typechecking the service",
});

const testStep = (packageName: string): CommandStep => ({
  args: ["run", "test", "--workspace", packageName],
  description: "Testing the service",
});

function createShell(): PlanShell {
  return {
    generatedFiles: new Map(),
    modifications: new Map(),
    deletedPaths: [],
    deletedDirectories: [],
    npmSteps: [],
    verifySteps: [],
    notes: [],
  };
}

export function isArtifactType(value: string): value is ArtifactType {
  return (artifactTypes as readonly string[]).includes(value);
}

export function normalizeArtifactName(input: string, label: string): string {
  const normalized = input.trim().toLowerCase();

  if (!/^[a-z][a-z0-9-]*$/.test(normalized)) {
    throw new Error(
      `${label} must start with a letter and contain only lowercase letters, numbers, and hyphens.`,
    );
  }

  return normalized;
}

function resolveServiceReference(registry: ServiceRegistry, reference: string): RegisteredService {
  const normalized = reference.trim().toLowerCase();
  const withSuffix = normalized.endsWith("-service") ? normalized : `${normalized}-service`;
  const found = registry.services.find(
    (service) =>
      service.name === normalized || service.name === withSuffix || service.slug === normalized,
  );

  if (!found) {
    const available = registry.services.map((service) => service.name).join(", ");
    throw new Error(`Unknown service "${reference}". Available services: ${available}.`);
  }

  return found;
}

function serviceContext(
  service: RegisteredService,
  hasDatabaseOverride?: boolean,
): Record<string, string | number | boolean> {
  const slug =
    service.slug ??
    (service.name.endsWith("-service") ? service.name.slice(0, -"-service".length) : service.name);
  const hasDatabase = hasDatabaseOverride ?? service.hasDatabase;

  return {
    serviceName: service.name,
    slug,
    shortName: slug,
    packageName: service.packageName,
    directory: service.directory,
    routePrefix: service.routePrefix ?? "",
    envKey: service.envKey ?? "",
    databaseName: service.databaseName ?? `microservice_scapfold_${slug.replaceAll("-", "_")}`,
    port: service.port,
    hasDatabase,
    exposeInDev: service.exposeInDev ?? false,
    pascalName: toPascalCase(slug),
    camelName: toLowerCamelCase(slug),
  };
}

function readOptional(filePath: string): string | undefined {
  return existsSync(filePath) ? readFileSync(filePath, "utf8") : undefined;
}

function relativeToRoot(paths: WorkspacePaths, filePath: string): string {
  return path.relative(paths.root, filePath).replaceAll("\\", "/");
}

function routerName(moduleName: string): string {
  return toLowerCamelCase(moduleName);
}

function schemaVarName(service: RegisteredService): string {
  const slug =
    service.slug ??
    (service.name.endsWith("-service") ? service.name.slice(0, -"-service".length) : service.name);
  return toLowerCamelCase(slug);
}

function databaseNameFor(service: RegisteredService, databaseBase = "microservice_scapfold"): string {
  const slug =
    service.slug ??
    (service.name.endsWith("-service") ? service.name.slice(0, -"-service".length) : service.name);
  return service.databaseName ?? `${toDatabaseIdentifier(databaseBase)}_${toDatabaseIdentifier(slug)}`;
}

function findMongooseImporters(serviceDirectory: string): string[] {
  const sourceRoot = path.join(serviceDirectory, "src");
  const configDatabasePath = path.join(sourceRoot, "config", "database.ts");
  const importers: string[] = [];

  if (!existsSync(sourceRoot)) {
    return importers;
  }

  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        visit(entryPath);
        continue;
      }

      if (!/\.(ts|mts|js|mjs)$/.test(entry.name)) {
        continue;
      }

      if (entryPath === configDatabasePath) {
        continue;
      }

      const source = readFileSync(entryPath, "utf8");

      if (source.includes('from "mongoose"') || source.includes("from 'mongoose'")) {
        importers.push(path.relative(serviceDirectory, entryPath).replaceAll("\\", "/"));
      }
    }
  };

  visit(sourceRoot);
  return importers.sort();
}

const moduleTemplateFiles: ReadonlyArray<{
  readonly template: string;
  readonly suffix: string;
  readonly databaseOnly?: boolean;
}> = [
  { template: "types.ts.template", suffix: "types.ts" },
  { template: "schema.ts.template", suffix: "schema.ts" },
  { template: "service.ts.template", suffix: "service.ts" },
  { template: "repository.ts.template", suffix: "repository.ts" },
  { template: "routes.ts.template", suffix: "routes.ts" },
  { template: "controller.ts.template", suffix: "controller.ts" },
  { template: "model.ts.template", suffix: "model.ts", databaseOnly: true },
];

const componentTemplates: Record<
  "controller" | "repository" | "validator",
  { readonly suffix: string; readonly template: string }
> = {
  controller: { suffix: "controller.ts", template: "controller.ts.template" },
  repository: { suffix: "repository.ts", template: "repository.ts.template" },
  validator: { suffix: "schema.ts", template: "schema.ts.template" },
};

function renderTemplateFile(
  root: "service" | "module" | "artifact",
  template: string,
  context: Record<string, string | number | boolean>,
): string {
  const source = readFileSync(path.join(resolveTemplateRoot(root), template), "utf8");
  return renderTemplate(source, context);
}

function moduleMountPath(service: RegisteredService, moduleName: string): string {
  const routePrefix = service.routePrefix;

  if (routePrefix === undefined || routePrefix === "") {
    throw new Error(
      `Service "${service.name}" has no routePrefix in the registry; add one before generating modules.`,
    );
  }

  return moduleName === "example" ? routePrefix : `${routePrefix}/${moduleName}`;
}

function planRoutesMount(
  routesSource: string,
  serviceDirectory: string,
  moduleName: string,
  mountPath: string,
): string {
  const camel = routerName(moduleName);
  const importLine = `import { ${camel}Router } from "../modules/${moduleName}/${moduleName}.routes.js";`;
  const useLine = `apiRouter.use("${mountPath}", ${camel}Router);`;

  if (routesSource.includes(`../modules/${moduleName}/`)) {
    throw new Error(
      `Route wiring for module "${moduleName}" already exists in ${path.join(serviceDirectory, "src/routes/index.ts")}.`,
    );
  }

  const lines = routesSource.split("\n");
  let lastImportIndex = -1;

  for (let index = 0; index < lines.length; index += 1) {
    if ((lines[index] ?? "").startsWith("import ")) {
      lastImportIndex = index;
    }
  }

  if (lastImportIndex === -1) {
    throw new Error(
      `Could not find the import block in ${path.join(serviceDirectory, "src/routes/index.ts")}.`,
    );
  }

  lines.splice(lastImportIndex + 1, 0, importLine);

  let lastUseIndex = -1;
  let declarationIndex = -1;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";

    if (line.trimStart().startsWith("apiRouter.use(")) {
      lastUseIndex = index;
    }

    if (line.includes("export const apiRouter = Router();")) {
      declarationIndex = index;
    }
  }

  if (lastUseIndex !== -1) {
    lines.splice(lastUseIndex + 1, 0, useLine);
  } else if (declarationIndex !== -1) {
    lines.splice(declarationIndex + 1, 0, "", useLine);
  } else {
    throw new Error(
      `Could not find apiRouter in ${path.join(serviceDirectory, "src/routes/index.ts")}.`,
    );
  }

  return lines.join("\n");
}

function unmountModuleRoutes(
  routesSource: string,
  serviceDirectory: string,
  moduleName: string,
): string {
  const camel = routerName(moduleName);
  const importPattern = new RegExp(
    `^import \\{[^}]+\\} from "\\.\\./modules/${moduleName}/[^"]+";\\r?\\n?`,
    "gm",
  );
  const usePattern = new RegExp(`^apiRouter\\.use\\([^\\n]*\\b${camel}Router\\);\\r?\\n?`, "gm");

  const hasImport = importPattern.test(routesSource);
  const hasUse = usePattern.test(routesSource);

  if (!hasImport && !hasUse) {
    throw new Error(
      `Could not find route wiring for module "${moduleName}" in ${path.join(serviceDirectory, "src/routes/index.ts")}; wire it out manually first.`,
    );
  }

  return routesSource.replace(importPattern, "").replace(usePattern, "");
}

function updatedRegistry(
  registry: ServiceRegistry,
  service: RegisteredService,
  changes: Partial<RegisteredService>,
  omitKeys: readonly (keyof RegisteredService)[] = [],
): ServiceRegistry {
  const updatedService: Record<string, unknown> = { ...service, ...changes };

  for (const key of omitKeys) {
    delete updatedService[key];
  }

  const result = serviceRegistrySchema.safeParse({
    ...registry,
    services: registry.services.map((entry) =>
      entry.name === service.name ? updatedService : entry,
    ),
  });

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".") || "registry"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Updated registry entry is invalid. ${problems}`);
  }

  return result.data;
}

function finishPlan(
  paths: WorkspacePaths,
  registry: ServiceRegistry,
  targetService: RegisteredService,
  serviceDirectory: string,
  type: ArtifactType,
  removal: boolean,
  subject: string,
  shell: PlanShell,
): ArtifactPlan {
  return {
    paths,
    type,
    removal,
    targetService,
    registry,
    serviceDirectory,
    subject,
    ...(shell.mountPath !== undefined ? { mountPath: shell.mountPath } : {}),
    ...(shell.databaseName !== undefined ? { databaseName: shell.databaseName } : {}),
    generatedFiles: shell.generatedFiles,
    modifications: shell.modifications,
    deletedPaths: shell.deletedPaths,
    deletedDirectories: shell.deletedDirectories,
    npmSteps: shell.npmSteps,
    verifySteps: shell.verifySteps,
    notes: shell.notes,
  };
}

export function planArtifact(input: ArtifactInput, cwd: string): ArtifactPlan {
  const paths = resolveWorkspacePaths(cwd);
  const registry = loadRegistry(paths.registryPath);
  const type = input.type;
  const removal = input.removal;

  if (type !== "service" && type !== "database") {
    if (input.service === undefined || input.service === "") {
      throw new Error(`--service is required for the ${type} type.`);
    }
  }

  if ((type === "service" || type === "database") && input.service !== undefined) {
    throw new Error(
      `--service is not used with the ${type} type; pass the service name as the name.`,
    );
  }

  if (type === "service" && !removal) {
    throw new Error('The service type uses "generate <name>" without the remove keyword.');
  }

  const serviceReference =
    type === "service" || type === "database" ? input.name : (input.service ?? "");
  const targetService = resolveServiceReference(registry, serviceReference);
  const serviceDirectory = path.join(paths.root, targetService.directory);

  if (type === "service") {
    return planServiceRemoval(paths, registry, targetService, serviceDirectory);
  }

  if (type === "database") {
    return removal
      ? planDatabaseDisable(paths, registry, targetService, serviceDirectory)
      : planDatabaseEnable(paths, registry, targetService, serviceDirectory);
  }

  const nameLabel =
    type === "module"
      ? "Module names"
      : type === "middleware"
        ? "Middleware names"
        : "Artifact names";
  const name = normalizeArtifactName(input.name, nameLabel);
  const shell = createShell();

  if (type === "module") {
    planModule(shell, paths, targetService, serviceDirectory, name, removal);
  } else if (type === "controller" || type === "repository" || type === "validator") {
    planModuleComponent(shell, paths, targetService, serviceDirectory, type, name, removal);
  } else if (type === "middleware") {
    planMiddleware(shell, paths, serviceDirectory, name, removal);
  } else {
    planTest(shell, paths, targetService, serviceDirectory, name, removal);
  }

  if (!removal) {
    shell.verifySteps.push(
      typecheckStep(targetService.packageName),
      testStep(targetService.packageName),
    );
  }

  return finishPlan(
    paths,
    registry,
    targetService,
    serviceDirectory,
    type,
    removal,
    `${type} "${name}" in ${targetService.name}`,
    shell,
  );
}

function planModule(
  shell: PlanShell,
  paths: WorkspacePaths,
  service: RegisteredService,
  serviceDirectory: string,
  moduleName: string,
  removal: boolean,
): void {
  const moduleDirectory = path.join(serviceDirectory, "src", "modules", moduleName);
  const routesPath = path.join(serviceDirectory, "src", "routes", "index.ts");

  if (removal) {
    if (!existsSync(moduleDirectory)) {
      throw new Error(`Module "${moduleName}" does not exist in ${service.directory}.`);
    }

    const routesSource = readOptional(routesPath);

    if (routesSource === undefined) {
      throw new Error(`Could not find ${relativeToRoot(paths, routesPath)}.`);
    }

    shell.modifications.set(
      routesPath,
      unmountModuleRoutes(routesSource, serviceDirectory, moduleName),
    );
    shell.deletedDirectories.push(moduleDirectory);

    const moduleTestPath = path.join(serviceDirectory, "tests", `${moduleName}.test.ts`);

    if (existsSync(moduleTestPath)) {
      shell.deletedPaths.push(moduleTestPath);
      shell.notes.push(`Also removed tests/${moduleName}.test.ts.`);
    }

    shell.notes.push("Run npm run typecheck to catch imports of the removed module.");
    return;
  }

  if (existsSync(moduleDirectory)) {
    throw new Error(
      `Module "${moduleName}" already exists in ${service.directory}. Remove it with generate remove module ${moduleName} --service ${serviceShortName(service)} first.`,
    );
  }

  const routesSource = readOptional(routesPath);

  if (routesSource === undefined) {
    throw new Error(`Could not find ${relativeToRoot(paths, routesPath)}.`);
  }

  const mountPath = moduleMountPath(service, moduleName);
  const context = {
    ...serviceContext(service),
    ...buildModuleContext(moduleName),
    moduleMount: mountPath,
  };

  for (const file of moduleTemplateFiles) {
    if (file.databaseOnly === true && !service.hasDatabase) {
      continue;
    }

    shell.generatedFiles.set(
      path.join(moduleDirectory, `${moduleName}.${file.suffix}`),
      renderTemplateFile("module", file.template, context),
    );
  }

  shell.modifications.set(
    routesPath,
    planRoutesMount(routesSource, serviceDirectory, moduleName, mountPath),
  );
  shell.mountPath = mountPath;
  shell.notes.push(
    `Add tests with: microservice-create generate test ${moduleName} --service ${serviceShortName(service)}`,
  );
}

function planModuleComponent(
  shell: PlanShell,
  paths: WorkspacePaths,
  service: RegisteredService,
  serviceDirectory: string,
  type: "controller" | "repository" | "validator",
  moduleName: string,
  removal: boolean,
): void {
  const moduleDirectory = path.join(serviceDirectory, "src", "modules", moduleName);
  const template = componentTemplates[type];
  const filePath = path.join(moduleDirectory, `${moduleName}.${template.suffix}`);

  if (!existsSync(moduleDirectory)) {
    throw new Error(
      `Module "${moduleName}" does not exist in ${service.directory}; generate the module first.`,
    );
  }

  if (removal) {
    if (!existsSync(filePath)) {
      throw new Error(`${relativeToRoot(paths, filePath)} does not exist.`);
    }

    shell.deletedPaths.push(filePath);
    shell.notes.push("Run npm run typecheck to catch imports of the removed file.");
    return;
  }

  if (existsSync(filePath)) {
    throw new Error(`${relativeToRoot(paths, filePath)} already exists.`);
  }

  if (type === "controller") {
    for (const suffix of ["schema.ts", "service.ts", "types.ts"]) {
      if (!existsSync(path.join(moduleDirectory, `${moduleName}.${suffix}`))) {
        throw new Error(
          `Module "${moduleName}" in ${service.directory} is missing ${moduleName}.${suffix}; generate the module first.`,
        );
      }
    }
  }

  if (type === "repository" && !existsSync(path.join(moduleDirectory, `${moduleName}.types.ts`))) {
    throw new Error(
      `Module "${moduleName}" in ${service.directory} is missing ${moduleName}.types.ts; generate the module first.`,
    );
  }

  const context = { ...serviceContext(service), ...buildModuleContext(moduleName) };
  shell.generatedFiles.set(filePath, renderTemplateFile("module", template.template, context));

  if (
    type === "repository" &&
    service.hasDatabase &&
    !existsSync(path.join(moduleDirectory, `${moduleName}.model.ts`))
  ) {
    shell.generatedFiles.set(
      path.join(moduleDirectory, `${moduleName}.model.ts`),
      renderTemplateFile("module", "model.ts.template", context),
    );
    shell.notes.push(`Also created ${moduleName}.model.ts for the database-backed repository.`);
  }
}

function planMiddleware(
  shell: PlanShell,
  paths: WorkspacePaths,
  serviceDirectory: string,
  name: string,
  removal: boolean,
): void {
  const filePath = path.join(serviceDirectory, "src", "middleware", `${name}.middleware.ts`);

  if (removal) {
    if (!existsSync(filePath)) {
      throw new Error(`${relativeToRoot(paths, filePath)} does not exist.`);
    }

    shell.deletedPaths.push(filePath);
    shell.notes.push(
      "Remove the middleware usage from src/app.ts and run npm run typecheck to confirm.",
    );
    return;
  }

  if (existsSync(filePath)) {
    throw new Error(`${relativeToRoot(paths, filePath)} already exists.`);
  }

  const context = {
    artifactName: name,
    artifactCamel: toLowerCamelCase(name),
    artifactPascal: toPascalCase(name),
  };
  shell.generatedFiles.set(
    filePath,
    renderTemplateFile("artifact", "middleware.ts.template", context),
  );
  shell.notes.push(
    "Wire it in src/app.ts next to the other middleware, then run the service tests.",
  );
}

function planTest(
  shell: PlanShell,
  paths: WorkspacePaths,
  service: RegisteredService,
  serviceDirectory: string,
  name: string,
  removal: boolean,
): void {
  const filePath = path.join(serviceDirectory, "tests", `${name}.test.ts`);
  const moduleDirectory = path.join(serviceDirectory, "src", "modules", name);

  if (removal) {
    if (!existsSync(filePath)) {
      throw new Error(`${relativeToRoot(paths, filePath)} does not exist.`);
    }

    shell.deletedPaths.push(filePath);
    return;
  }

  if (existsSync(filePath)) {
    throw new Error(`${relativeToRoot(paths, filePath)} already exists.`);
  }

  const context = serviceContext(service);

  if (existsSync(moduleDirectory)) {
    const mountPath = moduleMountPath(service, name);
    shell.generatedFiles.set(
      filePath,
      renderTemplateFile("artifact", "test.module.ts.template", {
        ...context,
        ...buildModuleContext(name),
        moduleMount: mountPath,
      }),
    );
    shell.mountPath = mountPath;
    return;
  }

  shell.generatedFiles.set(
    filePath,
    renderTemplateFile("artifact", "test.smoke.ts.template", context),
  );
  shell.notes.push(`"${name}" is not a module, so this is a service smoke test.`);
}

function planServiceRemoval(
  paths: WorkspacePaths,
  registry: ServiceRegistry,
  service: RegisteredService,
  serviceDirectory: string,
): ArtifactPlan {
  if (service.type === "gateway") {
    throw new Error("The gateway cannot be removed with generate remove.");
  }

  if (!existsSync(serviceDirectory)) {
    throw new Error(
      `Directory "${service.directory}" was not found; remove the registry entry manually if the service was deleted.`,
    );
  }

  const remaining = registry.services.filter((entry) => entry.name !== service.name);
  const result = serviceRegistrySchema.safeParse({ ...registry, services: remaining });

  if (!result.success) {
    throw new Error("The registry is invalid after removing the service.");
  }

  const nextRegistry = result.data;
  const shell = createShell();
  shell.modifications.set(paths.registryPath, `${JSON.stringify(nextRegistry, null, 2)}\n`);

  const rootPackageJson = JSON.parse(readFileSync(paths.rootPackageJsonPath, "utf8")) as {
    scripts?: Record<string, string>;
    [key: string]: unknown;
  };
  const composeFiles = updateComposeFiles(paths, nextRegistry);

  shell.modifications.set(
    paths.rootPackageJsonPath,
    updateRootScripts(paths, rootPackageJson, nextRegistry),
  );
  shell.modifications.set(
    paths.rootEnvExamplePath,
    updateRootEnvironmentExample(paths, nextRegistry),
  );
  shell.modifications.set(paths.composePath, composeFiles.compose);
  shell.modifications.set(paths.composeDevPath, composeFiles.composeDev);

  const manifestLines = workspaceManifestLines(paths, nextRegistry).join("\n");

  for (const dockerfilePath of dockerfilePaths(paths, nextRegistry)) {
    shell.modifications.set(
      dockerfilePath,
      replaceMarkedBlocks(
        readFileSync(dockerfilePath, "utf8"),
        "WORKSPACE MANIFESTS",
        manifestLines,
        dockerfilePath,
      ),
    );
  }

  shell.deletedDirectories.push(serviceDirectory);
  shell.npmSteps.push(installStep);
  shell.notes.push(
    `Removed dev:${serviceShortName(service)} and refreshed Compose and registry files.`,
  );

  return finishPlan(
    paths,
    nextRegistry,
    service,
    serviceDirectory,
    "service",
    true,
    service.name,
    shell,
  );
}

function planDatabaseEnable(
  paths: WorkspacePaths,
  registry: ServiceRegistry,
  service: RegisteredService,
  serviceDirectory: string,
): ArtifactPlan {
  if (service.hasDatabase) {
    throw new Error(`Service "${service.name}" is already database-backed.`);
  }

  if (!existsSync(serviceDirectory)) {
    throw new Error(`Directory "${service.directory}" was not found.`);
  }

  const importers = findMongooseImporters(serviceDirectory);

  if (importers.length > 0) {
    throw new Error(
      `These files already import mongoose before the database was enabled: ${importers.join(", ")}. Remove them first.`,
    );
  }

  const databasePath = path.join(serviceDirectory, "src", "config", "database.ts");

  if (existsSync(databasePath)) {
    throw new Error(
      `Could not enable the database: ${relativeToRoot(paths, databasePath)} already exists.`,
    );
  }

  const databaseName = databaseNameFor(service, registry.databaseBase);
  const surgeryContext = {
    serviceName: service.name,
    schemaVarName: schemaVarName(service),
    databaseName,
  };
  const shell = createShell();
  shell.databaseName = databaseName;

  const requiredFiles: ReadonlyArray<{
    readonly relative: string;
    readonly enable: (source: string) => string;
  }> = [
    {
      relative: "src/config/env.ts",
      enable: (source) => enableEnvDatabase(source, surgeryContext),
    },
    { relative: "src/app.ts", enable: enableAppDatabase },
    { relative: "src/server.ts", enable: enableServerDatabase },
    { relative: "package.json", enable: enablePackageDatabase },
  ];

  for (const target of requiredFiles) {
    const filePath = path.join(serviceDirectory, target.relative);
    const source = readOptional(filePath);

    if (source === undefined) {
      throw new Error(
        `Could not enable the database: ${relativeToRoot(paths, filePath)} was not found.`,
      );
    }

    shell.modifications.set(filePath, target.enable(source));
  }

  const optionalFiles: ReadonlyArray<{
    readonly relative: string;
    readonly marker: string;
    readonly enable: (source: string) => string;
  }> = [
    {
      relative: "tests/health.test.ts",
      marker: "returns readiness without a database dependency",
      enable: enableHealthTestDatabase,
    },
    {
      relative: ".env.example",
      marker: "PORT=",
      enable: (source) => enableEnvExampleDatabase(source, surgeryContext),
    },
    {
      relative: "README.md",
      marker: "- Storage:",
      enable: (source) => enableReadmeDatabase(source, surgeryContext),
    },
  ];

  for (const target of optionalFiles) {
    const filePath = path.join(serviceDirectory, target.relative);
    const source = readOptional(filePath);

    if (source !== undefined && source.includes(target.marker)) {
      shell.modifications.set(filePath, target.enable(source));
    }
  }

  shell.generatedFiles.set(
    databasePath,
    renderTemplateFile("service", "src/config/database.ts.template", serviceContext(service, true)),
  );

  const nextRegistry = updatedRegistry(registry, service, { hasDatabase: true, databaseName });
  shell.modifications.set(paths.registryPath, `${JSON.stringify(nextRegistry, null, 2)}\n`);

  const composeFiles = updateComposeFiles(paths, nextRegistry);
  shell.modifications.set(paths.composePath, composeFiles.compose);
  shell.modifications.set(paths.composeDevPath, composeFiles.composeDev);

  shell.npmSteps.push(installStep);
  shell.verifySteps.push(typecheckStep(service.packageName), testStep(service.packageName));
  shell.notes.push(
    "Existing modules keep their current storage; new modules will use the database.",
  );

  return finishPlan(
    paths,
    nextRegistry,
    service,
    serviceDirectory,
    "database",
    false,
    `database for ${service.name}`,
    shell,
  );
}

function planDatabaseDisable(
  paths: WorkspacePaths,
  registry: ServiceRegistry,
  service: RegisteredService,
  serviceDirectory: string,
): ArtifactPlan {
  if (!service.hasDatabase) {
    throw new Error(`Service "${service.name}" is not database-backed.`);
  }

  const importers = findMongooseImporters(serviceDirectory);

  if (importers.length > 0) {
    throw new Error(
      `These files still use the database: ${importers.join(", ")}. Remove them (for example generate remove module <name> --service ${serviceShortName(service)}) before removing the database.`,
    );
  }

  const shell = createShell();
  const surgeryContext = {
    serviceName: service.name,
    schemaVarName: schemaVarName(service),
    databaseName: databaseNameFor(service, registry.databaseBase),
  };

  const targets: ReadonlyArray<{
    readonly relative: string;
    readonly required: boolean;
    readonly marker: string;
    readonly disable: (source: string) => string;
  }> = [
    {
      relative: "src/config/env.ts",
      required: true,
      marker: "MONGODB_URI",
      disable: disableEnvDatabase,
    },
    {
      relative: "src/app.ts",
      required: true,
      marker: "isDatabaseReady()",
      disable: disableAppDatabase,
    },
    {
      relative: "src/server.ts",
      required: true,
      marker: "connectToDatabase(",
      disable: disableServerDatabase,
    },
    {
      relative: "package.json",
      required: true,
      marker: '"mongoose"',
      disable: disablePackageDatabase,
    },
    {
      relative: "tests/health.test.ts",
      required: false,
      marker: "reports degraded readiness",
      disable: disableHealthTestDatabase,
    },
    {
      relative: ".env.example",
      required: false,
      marker: "MONGODB_URI=",
      disable: disableEnvExampleDatabase,
    },
    {
      relative: "README.md",
      required: false,
      marker: "- Database: `",
      disable: (source) => disableReadmeDatabase(source, surgeryContext),
    },
  ];

  for (const target of targets) {
    const filePath = path.join(serviceDirectory, target.relative);
    const source = readOptional(filePath);

    if (source === undefined) {
      if (target.required) {
        throw new Error(
          `Could not remove the database: ${relativeToRoot(paths, filePath)} was not found.`,
        );
      }

      continue;
    }

    if (source.includes(target.marker)) {
      shell.modifications.set(filePath, target.disable(source));
    } else if (target.required) {
      throw new Error(
        `Could not remove the database: ${relativeToRoot(paths, filePath)} no longer contains "${target.marker}".`,
      );
    }
  }

  const databasePath = path.join(serviceDirectory, "src", "config", "database.ts");

  if (existsSync(databasePath)) {
    shell.deletedPaths.push(databasePath);
  } else {
    shell.notes.push(`${relativeToRoot(paths, databasePath)} was already missing.`);
  }

  const nextRegistry = updatedRegistry(registry, service, { hasDatabase: false }, ["databaseName"]);
  shell.modifications.set(paths.registryPath, `${JSON.stringify(nextRegistry, null, 2)}\n`);

  const composeFiles = updateComposeFiles(paths, nextRegistry);
  shell.modifications.set(paths.composePath, composeFiles.compose);
  shell.modifications.set(paths.composeDevPath, composeFiles.composeDev);

  shell.npmSteps.push(installStep);
  shell.verifySteps.push(typecheckStep(service.packageName), testStep(service.packageName));
  shell.notes.push("The service falls back to in-memory storage for new modules.");

  return finishPlan(
    paths,
    nextRegistry,
    service,
    serviceDirectory,
    "database",
    true,
    `database for ${service.name}`,
    shell,
  );
}
