import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

let cachedVersion: string | undefined;

export function readCliVersion(): string {
  if (cachedVersion !== undefined) {
    return cachedVersion;
  }

  const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
  const packageJsonPath = path.resolve(moduleDirectory, "..", "package.json");
  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as { version?: string };
  cachedVersion = packageJson.version ?? "0.0.0";
  return cachedVersion;
}
