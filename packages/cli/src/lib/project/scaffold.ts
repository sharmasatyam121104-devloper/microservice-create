import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspaceRoot } from "@microservice-create/config";

export interface ScaffoldEntry {
  readonly source: string;
  readonly target: string;
}

export interface BuiltScaffold {
  readonly targetRoot: string;
  readonly fileCount: number;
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

const FRAMEWORK_SOURCES = [
  { source: "packages/cli/framework/scripts", target: "scripts" },
  { source: "packages/cli/framework/apps/api-gateway", target: "apps/api-gateway" },
] as const;

const CANONICAL_EXCLUDED_DIRECTORIES = new Set([
  ...EXCLUDED_DIRECTORIES,
  ".turbo",
  ".cache",
  "tmp",
  "temp",
  ".tmp",
  ".vitest",
]);

const CANONICAL_EXCLUDED_PATHS = new Set(["packages/cli/framework", "packages/cli/tests"]);

function normalizeRelativePath(value: string): string {
  return value.split(path.sep).join("/");
}

function isExcludedScaffoldFile(fileName: string): boolean {
  return (
    EXCLUDED_FILES.has(fileName) ||
    fileName === ".env" ||
    fileName === ".env.local" ||
    (fileName.startsWith(".env.") && fileName.endsWith(".local")) ||
    fileName.endsWith(".tgz") ||
    fileName.endsWith(".log") ||
    fileName.endsWith(".tsbuildinfo") ||
    fileName === ".DS_Store" ||
    fileName === "Thumbs.db"
  );
}

function collectMappedDirectory(
  sourceRoot: string,
  sourceRelativeDirectory: string,
  targetRelativeDirectory: string,
  entries: ScaffoldEntry[],
): void {
  const directoryPath = path.join(sourceRoot, sourceRelativeDirectory);

  if (!existsSync(directoryPath)) {
    return;
  }

  for (const dirent of readdirSync(directoryPath, { withFileTypes: true })) {
    const sourceRelativePath = path.join(sourceRelativeDirectory, dirent.name);
    const targetRelativePath = path.join(targetRelativeDirectory, dirent.name);

    if (dirent.isDirectory()) {
      if (
        CANONICAL_EXCLUDED_DIRECTORIES.has(dirent.name) ||
        CANONICAL_EXCLUDED_PATHS.has(normalizeRelativePath(sourceRelativePath))
      ) {
        continue;
      }

      collectMappedDirectory(sourceRoot, sourceRelativePath, targetRelativePath, entries);
      continue;
    }

    if (dirent.isFile() && !isExcludedScaffoldFile(dirent.name)) {
      entries.push({
        source: path.join(sourceRoot, sourceRelativePath),
        target: targetRelativePath,
      });
    }
  }
}

export function collectCanonicalScaffoldEntries(workspaceRoot: string): ScaffoldEntry[] {
  const entries: ScaffoldEntry[] = [];

  for (const fileName of ROOT_FILES) {
    const source = path.join(workspaceRoot, fileName);

    if (existsSync(source)) {
      entries.push({ source, target: fileName });
    }
  }

  for (const mapping of FRAMEWORK_SOURCES) {
    const sourceDirectory = path.join(workspaceRoot, mapping.source);

    if (!existsSync(sourceDirectory)) {
      throw new Error(`Framework source directory is missing: ${mapping.source}`);
    }

    collectMappedDirectory(workspaceRoot, mapping.source, mapping.target, entries);
  }

  const packagesRoot = path.join(workspaceRoot, "packages");

  if (!existsSync(packagesRoot)) {
    throw new Error(`Packages directory is missing: ${packagesRoot}`);
  }

  for (const dirent of readdirSync(packagesRoot, { withFileTypes: true })) {
    if (!dirent.isDirectory() || CANONICAL_EXCLUDED_DIRECTORIES.has(dirent.name)) {
      continue;
    }

    const relativeDirectory = path.join("packages", dirent.name);

    if (CANONICAL_EXCLUDED_PATHS.has(normalizeRelativePath(relativeDirectory))) {
      continue;
    }

    collectMappedDirectory(workspaceRoot, relativeDirectory, relativeDirectory, entries);
  }

  return entries.sort((left, right) => left.target.localeCompare(right.target));
}

export function defaultScaffoldTarget(workspaceRoot: string): string {
  return path.join(workspaceRoot, "packages", "cli", "scaffold");
}

export function buildCanonicalScaffold(workspaceRoot: string): BuiltScaffold {
  const entries = collectCanonicalScaffoldEntries(workspaceRoot);
  const targetRoot = defaultScaffoldTarget(workspaceRoot);

  rmSync(targetRoot, { recursive: true, force: true });

  for (const entry of entries) {
    const targetPath = path.join(targetRoot, entry.target);
    mkdirSync(path.dirname(targetPath), { recursive: true });
    copyFileSync(entry.source, targetPath);
  }

  return { targetRoot, fileCount: entries.length };
}

function collectActualFiles(root: string, relativeDirectory: string, files: string[]): void {
  const directoryPath = path.join(root, relativeDirectory);

  for (const dirent of readdirSync(directoryPath, { withFileTypes: true })) {
    const relativePath = path.join(relativeDirectory, dirent.name);

    if (dirent.isDirectory()) {
      collectActualFiles(root, relativePath, files);
    } else if (dirent.isFile()) {
      files.push(relativePath);
    }
  }
}

export function findScaffoldDifferences(workspaceRoot: string): string[] {
  const targetRoot = defaultScaffoldTarget(workspaceRoot);

  if (!existsSync(targetRoot)) {
    return [`scaffold directory is missing: ${targetRoot}`];
  }

  const expected = collectCanonicalScaffoldEntries(workspaceRoot);
  const actualFiles: string[] = [];
  collectActualFiles(targetRoot, "", actualFiles);

  const actualByTarget = new Map(
    actualFiles.map((relativePath) => [
      normalizeRelativePath(relativePath),
      path.join(targetRoot, relativePath),
    ]),
  );
  const differences: string[] = [];

  for (const entry of expected) {
    const target = normalizeRelativePath(entry.target);
    const actualPath = actualByTarget.get(target);

    if (actualPath === undefined) {
      differences.push(`missing: ${target}`);
      continue;
    }

    actualByTarget.delete(target);

    if (!readFileSync(entry.source).equals(readFileSync(actualPath))) {
      differences.push(`outdated: ${target}`);
    }
  }

  for (const target of [...actualByTarget.keys()].sort()) {
    differences.push(`unexpected: ${target}`);
  }

  return differences.sort();
}
