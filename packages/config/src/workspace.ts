import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

interface PackageJsonShape {
  workspaces?: unknown;
}

export function findWorkspaceRoot(startDirectory: string = process.cwd()): string {
  let currentDirectory = path.resolve(startDirectory);

  while (true) {
    const packageJsonPath = path.join(currentDirectory, "package.json");

    if (existsSync(packageJsonPath)) {
      try {
        const packageJsonText = readFileSync(packageJsonPath, "utf8");
        const packageJson = JSON.parse(packageJsonText) as PackageJsonShape;

        if (packageJson.workspaces !== undefined) {
          return currentDirectory;
        }
      } catch {
        // A malformed package.json is not the workspace root. Keep walking up.
      }
    }

    const parentDirectory = path.dirname(currentDirectory);

    if (parentDirectory === currentDirectory) {
      throw new Error(
        `Could not find the workspace root starting from "${startDirectory}". ` +
          "Run this command from inside the monorepo.",
      );
    }

    currentDirectory = parentDirectory;
  }
}

export function resolveLogDirectory(
  serviceName: string,
  configuredDirectory: string = "logs",
): string {
  const workspaceRoot = findWorkspaceRoot();
  return path.resolve(workspaceRoot, configuredDirectory, serviceName);
}
