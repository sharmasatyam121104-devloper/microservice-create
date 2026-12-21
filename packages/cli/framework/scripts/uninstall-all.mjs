#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { fileURLToPath } from "node:url";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(scriptsDirectory, "..");
const rootPackageJsonPath = path.join(workspaceRoot, "package.json");
const registryPath = path.join(workspaceRoot, "service-registry.json");

function printHelp() {
  console.log(`Usage: npm run uninstall:all [-- --yes]

Removes every project node_modules directory. Source files, package manifests,
lockfiles, environment files, Docker files, and data are never removed.

Options:
  --yes, -y          Skip the confirmation prompt.

PowerShell bypass for non-interactive use:
  $env:UNINSTALL_ALL_YES=1; npm run uninstall:all`);
}

function expandWorkspacePattern(pattern) {
  const normalized = pattern.replaceAll("\\", "/");

  if (!normalized.includes("*")) {
    return [path.resolve(workspaceRoot, normalized)];
  }

  if (!normalized.endsWith("/*")) {
    throw new Error(`Unsupported workspace pattern "${pattern}". Only a trailing /* is supported.`);
  }

  const parent = path.resolve(workspaceRoot, normalized.slice(0, -2));

  if (!existsSync(parent)) {
    return [];
  }

  return readdirSync(parent, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && existsSync(path.join(parent, entry.name, "package.json")),
    )
    .map((entry) => path.join(parent, entry.name));
}

function workspaceDirectories() {
  const packageJson = JSON.parse(readFileSync(rootPackageJsonPath, "utf8"));
  const patterns = Array.isArray(packageJson.workspaces)
    ? packageJson.workspaces
    : Array.isArray(packageJson.workspaces?.packages)
      ? packageJson.workspaces.packages
      : [];
  const directories = new Set(patterns.flatMap(expandWorkspacePattern));

  if (existsSync(registryPath)) {
    const registry = JSON.parse(readFileSync(registryPath, "utf8"));

    for (const service of registry.services ?? []) {
      if (typeof service.directory === "string") {
        directories.add(path.resolve(workspaceRoot, service.directory));
      }
    }
  }

  return [...directories];
}

function dependencyDirectories() {
  const candidates = [
    path.join(workspaceRoot, "node_modules"),
    ...workspaceDirectories().map((directory) => path.join(directory, "node_modules")),
  ];
  const unique = new Map();

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    const relative = path.relative(workspaceRoot, resolved);

    if (
      relative.startsWith("..") ||
      path.isAbsolute(relative) ||
      path.basename(resolved) !== "node_modules"
    ) {
      throw new Error(`Refusing to remove a directory outside the project: ${resolved}`);
    }

    unique.set(resolved, resolved);
  }

  return [...unique.values()].sort((left, right) => right.length - left.length);
}

function directorySize(directory) {
  let total = 0;

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);

    try {
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        total += directorySize(entryPath);
      } else if (entry.isFile()) {
        total += statSync(entryPath).size;
      }
    } catch {
      // Files can disappear while the scan runs.
    }
  }

  return total;
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function confirmRemoval(directories) {
  if (stdin.isTTY) {
    const readline = createInterface({ input: stdin, output: stdout });

    try {
      const answer = await readline.question(
        `Remove ${directories.length} dependency director${directories.length === 1 ? "y" : "ies"}? (y/N) `,
      );
      return /^y(es)?$/i.test(answer.trim());
    } finally {
      readline.close();
    }
  }

  console.error(
    "Confirmation is required in a non-interactive terminal.\n" +
      "Run with `$env:UNINSTALL_ALL_YES=1; npm run uninstall:all` or pass `--yes`.",
  );
  return false;
}

async function main() {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    printHelp();
    return;
  }

  const assumeYes =
    process.argv.includes("--yes") ||
    process.argv.includes("-y") ||
    process.env.npm_config_yes === "true" ||
    process.env.UNINSTALL_ALL_YES === "1";

  const candidates = dependencyDirectories();
  const existing = candidates.filter((directory) => existsSync(directory));

  console.log("Project dependency directories:");

  if (existing.length === 0) {
    console.log("  No node_modules directories were found.");
    return;
  }

  for (const directory of existing) {
    const relative = path.relative(workspaceRoot, directory) || ".";
    console.log(`  ${relative} (${formatSize(directorySize(directory))})`);
  }

  if (!assumeYes && !(await confirmRemoval(existing))) {
    console.log("Dependency removal cancelled.");
    process.exitCode = 1;
    return;
  }

  let removed = 0;
  let skipped = 0;

  for (const directory of existing) {
    const relative = path.relative(workspaceRoot, directory) || ".";

    try {
      rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      removed += 1;
      console.log(`Removed ${relative}`);
    } catch (error) {
      skipped += 1;
      console.error(
        `Could not remove ${relative}: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  console.log(`\nDependency removal complete: ${removed} removed, ${skipped} failed.`);

  if (skipped > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`Uninstall failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
