import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface RootPackageJson {
  readonly scripts?: Record<string, string>;
  readonly engines?: Record<string, string>;
  readonly [key: string]: unknown;
}

export function readRootPackageJson(root: string): RootPackageJson {
  const filePath = path.join(root, "package.json");

  if (!existsSync(filePath)) {
    throw new Error(`No package.json found in ${root}.`);
  }

  try {
    return JSON.parse(readFileSync(filePath, "utf8")) as RootPackageJson;
  } catch (error) {
    throw new Error(
      `Could not parse ${filePath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

export function requireRootScript(root: string, script: string): void {
  const packageJson = readRootPackageJson(root);

  if (packageJson.scripts?.[script] === undefined) {
    throw new Error(`The root package.json has no "${script}" script.`);
  }
}

export function runNpm(args: readonly string[], cwd: string): number {
  const result = spawnSync("npm", [...args], {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    throw new Error(`npm ${args.join(" ")} failed: ${result.error.message}`);
  }

  return result.status ?? 1;
}

export interface CapturedCommand {
  readonly status: number;
  readonly stdout: string;
}

export function captureCommand(
  command: string,
  args: readonly string[],
  cwd: string,
): CapturedCommand {
  const result = spawnSync(command, [...args], {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
  });

  if (result.error) {
    return { status: 1, stdout: "" };
  }

  const stdout = typeof result.stdout === "string" ? result.stdout : String(result.stdout ?? "");

  return { status: result.status ?? 1, stdout };
}
