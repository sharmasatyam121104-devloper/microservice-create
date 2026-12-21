import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { serviceRegistrySchema } from "@microservice-scapfold/config";
import { toDatabaseIdentifier } from "../generator/names.js";
import { renderTemplate, replaceMarkedBlocks } from "../generator/render.js";
import {
  dockerfilePaths,
  workspaceManifestLines,
  type WorkspacePaths,
} from "../generator/workspace-updates.js";
import type { LogFunction, RunCommand } from "../generator/execute.js";
import { createNpmRunner } from "../generator/execute.js";
import {
  dockerRedisUrl,
  ensureGitignoreHasEnv,
  generateJwtSecret,
  isUsableJwtSecret,
  readJwtSecretFromContent,
  removeEnvKey,
  splitDatabaseFromUrl,
  upsertEnvContent,
  type EnvPromptValues,
} from "../generator/env-prompts.js";
import {
  collectScaffoldEntries,
  resolveCliPackageRoot,
  resolveScaffoldSource,
} from "./scaffold.js";

export interface CreateProjectInput {
  readonly name: string;
  readonly directory?: string;
  readonly install: boolean;
  readonly git: boolean;
  readonly dryRun: boolean;
  readonly envValues?: EnvPromptValues;
  readonly databaseBase?: string;
}

export interface CreateProjectDependencies {
  readonly cwd: string;
  readonly log: LogFunction;
  readonly runCommand?: RunCommand;
  readonly runGit?: (directory: string) => void;
}

export interface CreateProjectResult {
  readonly targetDirectory: string;
  readonly sourceRoot: string;
  readonly fileCount: number;
  readonly applied: boolean;
}

export function isValidProjectName(name: string): boolean {
  return /^[a-z][a-z0-9-]*$/.test(name);
}

export function projectNameFromDirectory(directory: string): string {
  const normalized = path
    .basename(path.resolve(directory))
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (isValidProjectName(normalized)) {
    return normalized;
  }

  const prefixed = `app-${normalized}`.replace(/-+/g, "-").replace(/-+$/g, "");
  return isValidProjectName(prefixed) ? prefixed : "my-microservices";
}

function projectTemplateContext(name: string): Record<string, string | number | boolean> {
  return {
    projectName: name,
    databaseBase: toDatabaseIdentifier(name),
    projectDescription: "Microservices project created with microservice-create.",
  };
}

function environmentWithJwtSecret(exampleContent: string, secret: string): string {
  const jwtSecretLine = `JWT_SECRET=${secret}`;
  const jwtSecretPattern = /^JWT_SECRET=.*$/m;
  const withoutExampleUrlComments = exampleContent
    .replace(/^#\s*(MONGODB_URI|DATABASE_URL|REDIS_URL)=.*\n?/gm, "")
    .replace(/^(MONGODB_URI|DATABASE_URL|REDIS_URL)=.*\n?/gm, "");

  return jwtSecretPattern.test(withoutExampleUrlComments)
    ? withoutExampleUrlComments.replace(jwtSecretPattern, jwtSecretLine)
    : `${withoutExampleUrlComments.trimEnd()}\n${jwtSecretLine}\n`;
}

function applyEnvValues(content: string, envValues: EnvPromptValues | undefined): string {
  if (!envValues) return content;
  let next = content;
  for (const [key, value] of Object.entries(envValues)) {
    if (value) {
      const envKey = key as "MONGODB_URI" | "DATABASE_URL" | "REDIS_URL";
      if (envKey === "REDIS_URL") {
        next = upsertEnvContent(next, envKey, value);
        next = upsertEnvContent(next, "DOCKER_REDIS_URL", dockerRedisUrl(value));
      } else {
        next = upsertEnvContent(next, envKey, splitDatabaseFromUrl(value).serverUrl);
      }
    }
  }
  // When user chose one DB, drop the other DB key to avoid confusion.
  if (envValues.MONGODB_URI && !envValues.DATABASE_URL) next = removeEnvKey(next, "DATABASE_URL");
  if (envValues.DATABASE_URL && !envValues.MONGODB_URI) next = removeEnvKey(next, "MONGODB_URI");
  return next;
}

function defaultRunGit(directory: string): void {
  const result = spawnSync("git", ["init"], {
    cwd: directory,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    throw new Error(`git init failed: ${result.error.message}`);
  }

  if (result.status !== 0) {
    throw new Error(`git init failed with exit code ${String(result.status)}.`);
  }
}

function resolveTargetDirectory(input: CreateProjectInput, cwd: string): string {
  return input.directory !== undefined
    ? path.resolve(cwd, input.directory)
    : path.join(cwd, input.name);
}

function assertTargetAvailable(targetDirectory: string, cwd: string): boolean {
  if (!existsSync(targetDirectory)) {
    return true;
  }

  // Allow creating a project inside the current working directory
  // (e.g. `microservice-create create .`). Do not treat it as "not empty".
  if (path.resolve(targetDirectory) === path.resolve(cwd)) {
    return false;
  }

  const stats = readdirSync(targetDirectory);

  if (stats.length > 0) {
    throw new Error(`Directory "${targetDirectory}" already exists and is not empty.`);
  }

  return false;
}

function refreshWorkspaceManifests(targetDirectory: string): void {
  const registryPath = path.join(targetDirectory, "service-registry.json");
  const registrySource = JSON.parse(readFileSync(registryPath, "utf8")) as unknown;
  const registryResult = serviceRegistrySchema.safeParse(registrySource);

  if (!registryResult.success) {
    throw new Error("The generated project has an invalid service-registry.json.");
  }

  const paths: WorkspacePaths = {
    root: targetDirectory,
    registryPath,
    rootPackageJsonPath: path.join(targetDirectory, "package.json"),
    rootEnvExamplePath: path.join(targetDirectory, ".env.example"),
    composePath: path.join(targetDirectory, "docker-compose.yml"),
    composeDevPath: path.join(targetDirectory, "docker-compose.dev.yml"),
  };
  const manifestLines = workspaceManifestLines(paths, registryResult.data).join("\n");

  for (const dockerfilePath of dockerfilePaths(paths, registryResult.data)) {
    const content = readFileSync(dockerfilePath, "utf8");
    writeFileSync(
      dockerfilePath,
      replaceMarkedBlocks(content, "WORKSPACE MANIFESTS", manifestLines, dockerfilePath),
      "utf8",
    );
  }
}

function writeDatabaseBase(targetDirectory: string, databaseBase: string): void {
  const registryPath = path.join(targetDirectory, "service-registry.json");
  const registrySource = JSON.parse(readFileSync(registryPath, "utf8")) as unknown;
  const registryResult = serviceRegistrySchema.safeParse({
    ...(typeof registrySource === "object" && registrySource !== null ? registrySource : {}),
    databaseBase,
  });

  if (!registryResult.success) {
    throw new Error("The generated project has an invalid service-registry.json.");
  }

  writeFileSync(registryPath, `${JSON.stringify(registryResult.data, null, 2)}\n`, "utf8");
}

function formatTopLevelTargets(targets: readonly string[]): string[] {
  const topLevel = new Set<string>();

  for (const target of targets) {
    const segments = target.split(path.sep);
    topLevel.add(segments.length > 1 ? segments[0] : target);
  }

  return [...topLevel].sort((left, right) => left.localeCompare(right));
}

export function formatCreatePlanLines(
  input: CreateProjectInput,
  targetDirectory: string,
  sourceRoot: string,
  fileCount: number,
  topLevelTargets: readonly string[],
): string[] {
  const lines = [
    `Project plan for "${input.name}":`,
    `  source:    ${sourceRoot}`,
    `  directory: ${targetDirectory}`,
    `  files:     ${String(fileCount)}`,
    `  install:   ${input.install ? "yes" : "no"}`,
    `  git:       ${input.git ? "yes" : "no"}`,
  ];

  if (input.dryRun) {
    lines.push("", `Dry run: would create ${String(fileCount)} files:`);

    for (const target of topLevelTargets) {
      lines.push(`  ${target}`);
    }

    lines.push("", "No files were changed.");
  }

  return lines;
}

export function formatCreateSuccessLines(
  input: CreateProjectInput,
  targetDirectory: string,
  cwd: string,
  environmentCreated: boolean,
): string[] {
  const relativeTarget = path.relative(cwd, targetDirectory) || ".";
  const lines = [
    "",
    `Created project "${input.name}" in ${targetDirectory}.`,
    "",
    environmentCreated
      ? "  .env created with a random JWT_SECRET."
      : "  Existing .env kept; make sure JWT_SECRET is set.",
    "",
    "Next steps:",
    ...(relativeTarget === "." ? [] : [`  cd ${relativeTarget}`]),
  ];

  if (!input.install) {
    lines.push("  npm run install:all");
  }

  lines.push("  npm run dev:all");
  return lines;
}

export function createProject(
  input: CreateProjectInput,
  dependencies: CreateProjectDependencies,
): CreateProjectResult {
  const { log, cwd } = dependencies;

  if (!isValidProjectName(input.name)) {
    throw new Error(
      "Project names must start with a letter and contain only lowercase letters, numbers, and hyphens.",
    );
  }

  const packageRoot = resolveCliPackageRoot();
  const sourceRoot = resolveScaffoldSource(packageRoot);
  const targetDirectory = resolveTargetDirectory(input, cwd);
  const createdDirectory = assertTargetAvailable(targetDirectory, cwd);

  const codeEntries = collectScaffoldEntries(sourceRoot);
  const templatesDirectory = path.join(packageRoot, "templates", "project");
  const templateTargets = readdirSync(templatesDirectory)
    .filter((fileName) => fileName.endsWith(".template"))
    .map((fileName) => ({
      source: path.join(templatesDirectory, fileName),
      target: fileName.slice(0, -".template".length),
    }))
    .sort((left, right) => left.target.localeCompare(right.target));

  const environmentPath = path.join(targetDirectory, ".env");
  const environmentExists = existsSync(environmentPath);
  const existingEnvironment = environmentExists ? readFileSync(environmentPath, "utf8") : undefined;
  const fileCount = codeEntries.length + templateTargets.length + (environmentExists ? 0 : 1);
  const topLevelTargets = formatTopLevelTargets([
    ...codeEntries.map((entry) => entry.target),
    ...templateTargets.map((entry) => entry.target),
    ...(environmentExists ? [] : [".env"]),
  ]);

  log("");
  for (const line of formatCreatePlanLines(
    input,
    targetDirectory,
    sourceRoot,
    fileCount,
    topLevelTargets,
  )) {
    log(line);
  }

  if (input.dryRun) {
    return { targetDirectory, sourceRoot, fileCount, applied: false };
  }

  const written: string[] = [];

  try {
    mkdirSync(targetDirectory, { recursive: true });

    for (const entry of codeEntries) {
      const targetPath = path.join(targetDirectory, entry.target);
      mkdirSync(path.dirname(targetPath), { recursive: true });
      copyFileSync(entry.source, targetPath);
      written.push(targetPath);
    }

    const context = projectTemplateContext(input.name);

    for (const template of templateTargets) {
      const content = renderTemplate(readFileSync(template.source, "utf8"), context);
      const targetPath = path.join(targetDirectory, template.target);
      mkdirSync(path.dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, content, "utf8");
      written.push(targetPath);
    }

    refreshWorkspaceManifests(targetDirectory);
    writeDatabaseBase(targetDirectory, toDatabaseIdentifier(input.databaseBase ?? input.name));

    if (!environmentExists) {
      const exampleContent = readFileSync(path.join(targetDirectory, ".env.example"), "utf8");
      const environmentContent = applyEnvValues(
        environmentWithJwtSecret(exampleContent, generateJwtSecret()),
        input.envValues,
      );
      writeFileSync(environmentPath, environmentContent, "utf8");
      written.push(environmentPath);
      log("[OK] JWT_SECRET generated");
    } else {
      const currentEnvironment = readFileSync(environmentPath, "utf8");
      let updated = currentEnvironment;
      const secretGenerated = !isUsableJwtSecret(readJwtSecretFromContent(currentEnvironment));

      if (secretGenerated) {
        updated = upsertEnvContent(updated, "JWT_SECRET", generateJwtSecret());
      }

      if (input.envValues) {
        updated = applyEnvValues(updated, input.envValues);
      }

      if (updated !== existingEnvironment) {
        writeFileSync(environmentPath, updated, "utf8");
      }

      if (secretGenerated) {
        log("[OK] JWT_SECRET generated");
      }
    }

    const gitignorePath = path.join(targetDirectory, ".gitignore");
    if (existsSync(gitignorePath)) {
      const gitignore = readFileSync(gitignorePath, "utf8");
      const next = ensureGitignoreHasEnv(gitignore);
      if (next !== gitignore) {
        writeFileSync(gitignorePath, next, "utf8");
      }
    }

    const runCommand = dependencies.runCommand ?? createNpmRunner(targetDirectory, log);

    if (input.install) {
      let installCompleted = false;
      try {
        runCommand(
          ["install", "--no-audit", "--no-fund"],
          "Installing dependencies for the new project",
        );
        installCompleted = true;
        runCommand(["run", "build:packages"], "Building shared packages");
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        log("");
        if (installCompleted) {
          log("[WARN] Dependency installation succeeded, but building shared packages failed.");
          log("[WARN] Project files are saved. Run npm run build:packages manually.");
        } else {
          log("[WARN] Install failed. Project files are saved. Run npm install manually");
        }
        log(`[WARN] ${reason}`);
      }
    }

    if (input.git) {
      (dependencies.runGit ?? defaultRunGit)(targetDirectory);
    }
  } catch (error) {
    for (const filePath of written) {
      try {
        rmSync(filePath, { force: true });
      } catch {
        // Best effort: continue restoring the remaining files.
      }
    }

    if (createdDirectory) {
      try {
        rmSync(targetDirectory, { recursive: true, force: true });
      } catch {
        // Best effort: the directory may already be gone.
      }
    } else {
      // The directory existed but was empty, so everything inside was written by us.
      try {
        for (const entry of readdirSync(targetDirectory)) {
          rmSync(path.join(targetDirectory, entry), { recursive: true, force: true });
        }
      } catch {
        // Best effort: continue with the reported error.
      }

      if (existingEnvironment !== undefined) {
        try {
          writeFileSync(environmentPath, existingEnvironment, "utf8");
        } catch {
          // Best effort: keep the original environment file where possible.
        }
      }
    }

    log("");
    log("Creation failed. Rolled back changes.");
    throw error;
  }

  for (const line of formatCreateSuccessLines(input, targetDirectory, cwd, !environmentExists)) {
    log(line);
  }

  return { targetDirectory, sourceRoot, fileCount, applied: true };
}
