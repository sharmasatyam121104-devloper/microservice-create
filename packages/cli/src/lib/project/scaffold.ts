import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspaceRoot } from "@microservice-scapfold/config";

export interface ScaffoldEntry {
  readonly source: string;
  readonly target: string;
}

const ROOT_FILES = [
  "tsconfig.json",
  "eslint.config.js",
  ".prettierrc.json",
  ".prettierignore",
  ".gitignore",
  ".npmrc",
  ".nvmrc",
  ".dockerignore",
] as const;

const SOURCE_DIRECTORIES = ["scripts", "packages", "apps/api-gateway"] as const;

const EXCLUDED_DIRECTORIES = new Set([
  "node_modules",
  "dist",
  "coverage",
  ".git",
  "scaffold",
  "logs",
]);

const EXCLUDED_FILES = new Set([
  ".env",
  ".dev-pids.json",
  "package-lock.json",
  "build-scaffold.ts",
]);

export function resolveCliPackageRoot(): string {
  const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDirectory, "..", "..", "..");
}

export function isFrameworkRoot(candidate: string): boolean {
  return (
    existsSync(path.join(candidate, "scripts", "dev-all.mjs")) &&
    existsSync(path.join(candidate, "packages", "cli", "templates", "service")) &&
    existsSync(path.join(candidate, "apps", "api-gateway", "package.json"))
  );
}

export function resolveScaffoldSource(packageRoot: string): string {
  if (existsSync(path.join(packageRoot, "src"))) {
    try {
      const workspaceRoot = findWorkspaceRoot(packageRoot);

      if (isFrameworkRoot(workspaceRoot)) {
        return workspaceRoot;
      }
    } catch {
      // Not inside a workspace; fall back to the shipped scaffold below.
    }
  }

  const shippedScaffold = path.join(packageRoot, "scaffold");

  if (existsSync(shippedScaffold)) {
    return shippedScaffold;
  }

  throw new Error(
    "Scaffold files are missing from this installation of microservice-create. " +
      "Reinstall the package or run the command from a framework checkout.",
  );
}

function collectDirectory(root: string, relativeDirectory: string, entries: ScaffoldEntry[]): void {
  const directoryPath = path.join(root, relativeDirectory);

  if (!existsSync(directoryPath)) {
    return;
  }

  for (const dirent of readdirSync(directoryPath, { withFileTypes: true })) {
    const relativePath = path.join(relativeDirectory, dirent.name);

    if (dirent.isDirectory()) {
      if (EXCLUDED_DIRECTORIES.has(dirent.name)) {
        continue;
      }

      collectDirectory(root, relativePath, entries);
      continue;
    }

    if (dirent.isFile() && !EXCLUDED_FILES.has(dirent.name)) {
      entries.push({ source: path.join(root, relativePath), target: relativePath });
    }
  }
}

export function collectScaffoldEntries(root: string): ScaffoldEntry[] {
  const entries: ScaffoldEntry[] = [];

  for (const fileName of ROOT_FILES) {
    const source = path.join(root, fileName);

    if (existsSync(source)) {
      entries.push({ source, target: fileName });
    }
  }

  for (const directoryName of SOURCE_DIRECTORIES) {
    collectDirectory(root, directoryName, entries);
  }

  return entries.sort((left, right) => left.target.localeCompare(right.target));
}

export function buildScaffold(sourceRoot: string, targetRoot: string): number {
  rmSync(targetRoot, { recursive: true, force: true });
  const entries = collectScaffoldEntries(sourceRoot);

  for (const entry of entries) {
    const targetPath = path.join(targetRoot, entry.target);
    mkdirSync(path.dirname(targetPath), { recursive: true });
    copyFileSync(entry.source, targetPath);
  }

  return entries.length;
}
