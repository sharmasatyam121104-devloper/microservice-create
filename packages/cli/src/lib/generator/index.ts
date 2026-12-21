import path from "node:path";
import { createColorizer, shouldUseColor } from "../console/colors.js";
import { planArtifact, type ArtifactInput, type ArtifactPlan } from "./artifacts.js";
import {
  applyArtifactPlan,
  applyGeneration,
  createNpmRunner,
  createTryNpmRunner,
  type CommandResult,
  type LogFunction,
  type RunCommand,
  type TryRunCommand,
} from "./execute.js";
import { formatPrismaChecklist } from "./prisma-checklist.js";
import { planGeneration, type GenerateServiceInput, type GenerationPlan } from "./plan.js";

export type { ArtifactInput, ArtifactPlan, ArtifactType } from "./artifacts.js";
export { artifactTypes, isArtifactType, normalizeArtifactName, planArtifact } from "./artifacts.js";
export type {
  AuthDatabase,
  AuthDatabaseVariant,
  DatabaseProvider,
  DatabaseVariant,
} from "./auth-database.js";
export {
  authDatabases,
  databaseProviders,
  parseAuthDatabase,
  parseDatabase,
  promptAuthDatabase,
  promptDatabase,
} from "./auth-database.js";
export type { GenerateServiceInput, GenerationPlan } from "./plan.js";
export {
  isAuthServiceName,
  normalizeServiceName,
  serviceShortName,
  toEntityName,
} from "./names.js";
export type { ServiceNameDetails } from "./names.js";
export { loadRegistry, planGeneration, resolveWorkspacePaths } from "./plan.js";
export { buildModuleContext, renderTemplate, replaceMarkedBlocks } from "./render.js";
export {
  authServiceTemplateFiles,
  resolveTemplateRoot,
  resolveTemplatesRoot,
  serviceTemplateFiles,
  serviceTemplateFilesFor,
} from "./templates.js";

export interface GenerateServiceDependencies {
  readonly cwd?: string;
  readonly runCommand?: RunCommand;
  readonly tryRunCommand?: TryRunCommand;
  readonly log?: LogFunction;
  readonly colors?: boolean;
}

export interface GenerateServiceResult {
  readonly plan: GenerationPlan;
  readonly applied: boolean;
}

export function formatPlanLines(plan: GenerationPlan): string[] {
  return [
    `Service plan for ${plan.details.name}:`,
    `  directory: ${plan.details.directory}`,
    `  package:   ${plan.details.packageName}`,
    `  port:      ${String(plan.port)}`,
    `  route:     ${plan.details.routePrefix}`,
    `  database:  ${plan.database === "mongodb" ? "MongoDB (Mongoose)" : "PostgreSQL (Prisma)"} (${plan.details.databaseName})`,
    "  redis:     required (redis://localhost:6379)",
    `  dev port:  ${plan.exposeInDev ? "published" : "internal only"}`,
  ];
}

export function formatDryRunLines(plan: GenerationPlan): string[] {
  const lines = ["", `Dry run: would create ${String(plan.generatedFiles.size)} files and update:`];

  for (const filePath of plan.modifications.keys()) {
    lines.push(`  ${path.relative(plan.paths.root, filePath)}`);
  }

  lines.push("", "No files were changed.");
  return lines;
}

export function formatSuccessLines(plan: GenerationPlan): string[] {
  return [
    "",
    `Created ${plan.details.name}.`,
    "Next steps:",
    `  npm run dev:${plan.details.baseName}`,
    "  npm run dev:all",
    "  npm run stop:all",
  ];
}

export function generateService(
  input: GenerateServiceInput,
  dependencies: GenerateServiceDependencies = {},
): GenerateServiceResult {
  const cwd = dependencies.cwd ?? process.cwd();
  const log = dependencies.log ?? console.log;
  const colors = createColorizer(
    dependencies.colors ?? shouldUseColor(process.env, process.stdout.isTTY === true),
  );
  const plan = planGeneration(input, cwd);

  log("");
  for (const line of formatPlanLines(plan)) {
    log(line);
  }

  if (input.dryRun) {
    for (const line of formatDryRunLines(plan)) {
      log(line);
    }

    return { plan, applied: false };
  }

  const runCommand = dependencies.runCommand ?? createNpmRunner(plan.paths.root, log);
  const tryRunCommand: TryRunCommand =
    dependencies.tryRunCommand ??
    (dependencies.runCommand
      ? () => ({ output: "", exitCode: 0 }) satisfies CommandResult
      : createTryNpmRunner(plan.paths.root));

  applyGeneration(plan, {
    skipNpm: input.skipNpm === true,
    runCommand,
    tryRunCommand,
    log,
    colors: colors.enabled,
  });

  if (plan.jwtSecretGenerated) {
    log("[OK] JWT_SECRET generated");
  }

  for (const line of formatSuccessLines(plan)) {
    log(line);
  }

  if (plan.database === "prisma") {
    for (const line of formatPrismaChecklist(plan, colors)) {
      log(line);
    }
  }

  return { plan, applied: true };
}

function artifactHeader(plan: ArtifactPlan): string {
  if (plan.type === "database") {
    return plan.removal
      ? `Remove database from ${plan.targetService.name}:`
      : `Enable database on ${plan.targetService.name}:`;
  }

  if (plan.type === "service") {
    return `Remove service ${plan.targetService.name}:`;
  }

  return `${plan.removal ? "Remove" : "Create"} ${plan.subject}:`;
}

export function formatArtifactPlanLines(plan: ArtifactPlan): string[] {
  const lines = [artifactHeader(plan), `  service:   ${plan.targetService.name}`];
  const relativeDirectory = path
    .relative(plan.paths.root, plan.serviceDirectory)
    .replaceAll("\\", "/");

  lines.push(`  directory: ${relativeDirectory}`);

  if (plan.mountPath !== undefined) {
    lines.push(`  route:     ${plan.mountPath}`);
  }

  if (plan.databaseName !== undefined) {
    lines.push(`  database:  ${plan.databaseName}`);
  }

  lines.push(
    `  changes:   ${String(plan.generatedFiles.size)} to create, ` +
      `${String(plan.modifications.size)} to update, ` +
      `${String(plan.deletedPaths.length + plan.deletedDirectories.length)} to remove`,
  );

  for (const note of plan.notes) {
    lines.push(`  note:      ${note}`);
  }

  return lines;
}

export function formatArtifactDryRunLines(plan: ArtifactPlan): string[] {
  const lines = [""];

  if (plan.removal) {
    lines.push(
      `Dry run: would remove ${String(plan.deletedPaths.length + plan.deletedDirectories.length)} paths ` +
        `and update ${String(plan.modifications.size)} files:`,
    );
  } else {
    lines.push(
      `Dry run: would create ${String(plan.generatedFiles.size)} files ` +
        `and update ${String(plan.modifications.size)} files:`,
    );
  }

  for (const filePath of plan.generatedFiles.keys()) {
    lines.push(`  create ${path.relative(plan.paths.root, filePath)}`);
  }

  for (const filePath of plan.modifications.keys()) {
    lines.push(`  update ${path.relative(plan.paths.root, filePath)}`);
  }

  for (const filePath of plan.deletedPaths) {
    lines.push(`  delete ${path.relative(plan.paths.root, filePath)}`);
  }

  for (const directoryPath of plan.deletedDirectories) {
    lines.push(`  delete ${path.relative(plan.paths.root, directoryPath)}/`);
  }

  lines.push("", "No files were changed.");
  return lines;
}

export function formatArtifactSuccessLines(plan: ArtifactPlan): string[] {
  const lines: string[] = [];

  if (plan.type === "database") {
    lines.push(
      plan.removal
        ? `Removed the database from ${plan.targetService.name}.`
        : `Enabled the database for ${plan.targetService.name} (${plan.databaseName ?? ""}).`,
    );
  } else if (plan.type === "service") {
    lines.push(`Removed ${plan.targetService.name} from the workspace.`);
  } else {
    lines.push(`${plan.removal ? "Removed" : "Created"} ${plan.subject}.`);
  }

  if (plan.mountPath !== undefined && !plan.removal) {
    lines.push(`Routes are mounted at ${plan.mountPath}.`);
  }

  lines.push(...plan.notes);
  return lines;
}

export interface GenerateArtifactDependencies {
  readonly cwd?: string;
  readonly runCommand?: RunCommand;
  readonly log?: LogFunction;
}

export interface GenerateArtifactResult {
  readonly plan: ArtifactPlan;
  readonly applied: boolean;
}

export function generateArtifact(
  input: ArtifactInput,
  dependencies: GenerateArtifactDependencies = {},
): GenerateArtifactResult {
  const cwd = dependencies.cwd ?? process.cwd();
  const log = dependencies.log ?? console.log;
  const plan = planArtifact(input, cwd);

  log("");
  for (const line of formatArtifactPlanLines(plan)) {
    log(line);
  }

  if (input.dryRun) {
    for (const line of formatArtifactDryRunLines(plan)) {
      log(line);
    }

    return { plan, applied: false };
  }

  const runCommand = dependencies.runCommand ?? createNpmRunner(plan.paths.root, log);

  applyArtifactPlan(plan, {
    skipSteps: input.skipVerify === true,
    runCommand,
    log,
  });

  for (const line of formatArtifactSuccessLines(plan)) {
    log(line);
  }

  return { plan, applied: true };
}
