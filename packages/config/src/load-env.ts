import { existsSync } from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { findWorkspaceRoot } from "./workspace.js";

export function loadEnvironmentFiles(serviceDirectory: string = process.cwd()): void {
  const workspaceRoot = findWorkspaceRoot(serviceDirectory);
  const rootEnvironmentFile = path.join(workspaceRoot, ".env");
  const serviceEnvironmentFile = path.join(serviceDirectory, ".env");
  const explicitEnvironment = { ...process.env };

  if (existsSync(rootEnvironmentFile)) {
    dotenv.config({ path: rootEnvironmentFile, quiet: true });
  }

  if (existsSync(serviceEnvironmentFile) && serviceEnvironmentFile !== rootEnvironmentFile) {
    dotenv.config({ path: serviceEnvironmentFile, override: true, quiet: true });
  }

  for (const [key, value] of Object.entries(explicitEnvironment)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }
}
