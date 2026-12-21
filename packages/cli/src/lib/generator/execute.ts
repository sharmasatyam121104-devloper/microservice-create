import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createColorizer } from "../console/colors.js";
import type { ArtifactPlan } from "./artifacts.js";
import { ensurePostgresDatabase } from "./postgres-database.js";
import type { GenerationPlan } from "./plan.js";

export type RunCommand = (args: string[], description: string) => void;
export type LogFunction = (text: string) => void;

export interface CommandResult {
  readonly output: string;
  readonly exitCode: number;
}

export interface TryRunOptions {
  readonly cwd?: string;
}

export type TryRunCommand = (
  args: string[],
  description: string,
  options?: TryRunOptions,
) => CommandResult;

export interface ApplyOptions {
  readonly skipNpm: boolean;
  readonly runCommand: RunCommand;
  readonly tryRunCommand: TryRunCommand;
  readonly log: LogFunction;
  readonly colors: boolean;
}

export interface ArtifactApplyOptions {
  readonly skipSteps: boolean;
  readonly runCommand: RunCommand;
  readonly log: LogFunction;
}

function writeFileWithParents(filePath: string, content: string): void {
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

export function createNpmRunner(root: string, log: LogFunction): RunCommand {
  return (args, description) => {
    log("");
    log(`${description}...`);
    const usesNpx = args[0] === "npx";
    const result = spawnSync(usesNpx ? "npx" : "npm", usesNpx ? args.slice(1) : args, {
      cwd: root,
      stdio: "inherit",
      shell: process.platform === "win32",
    });

    if (result.error) {
      throw new Error(`${description} failed: ${result.error.message}`);
    }

    if (result.status !== 0) {
      throw new Error(`${description} failed with exit code ${String(result.status)}.`);
    }
  };
}

export function createTryNpmRunner(root: string): TryRunCommand {
  return (args, _description, options) => {
    const usesNpx = args[0] === "npx";
    const result = spawnSync(usesNpx ? "npx" : "npm", usesNpx ? args.slice(1) : args, {
      cwd: options?.cwd ?? root,
      encoding: "utf8",
      stdio: "pipe",
      shell: process.platform === "win32",
    });

    if (result.error) {
      return { output: result.error.message, exitCode: 1 };
    }

    const output = [result.stdout, result.stderr]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .join("\n")
      .trim();

    return { output, exitCode: result.status ?? 1 };
  };
}

function rollback(
  plan: GenerationPlan,
  originals: ReadonlyMap<string, string | null>,
  options: ApplyOptions,
): void {
  for (const [filePath, originalContent] of originals) {
    try {
      if (originalContent === null) {
        rmSync(filePath, { force: true });
      } else {
        writeFileSync(filePath, originalContent, "utf8");
      }
    } catch (error) {
      console.error(`Could not restore ${filePath}: ${String(error)}`);
    }
  }

  try {
    rmSync(plan.serviceDirectory, { recursive: true, force: true });
  } catch (error) {
    console.error(`Could not remove ${plan.serviceDirectory}: ${String(error)}`);
  }

  if (options.skipNpm) {
    return;
  }

  try {
    options.runCommand(
      ["install", "--no-audit", "--no-fund"],
      "Restoring dependencies after rollback",
    );
  } catch (error) {
    console.error(`Dependency restoration failed: ${String(error)}`);
  }
}

export function applyGeneration(plan: GenerationPlan, options: ApplyOptions): void {
  const packageLockPath = path.join(plan.paths.root, "package-lock.json");
  const colors = createColorizer(options.colors);
  const originals = new Map<string, string | null>();

  for (const filePath of [...plan.modifications.keys(), packageLockPath]) {
    originals.set(filePath, existsSync(filePath) ? readFileSync(filePath, "utf8") : null);
  }

  try {
    for (const [filePath, content] of plan.modifications) {
      writeFileWithParents(filePath, content);
    }

    for (const [filePath, content] of plan.generatedFiles) {
      writeFileWithParents(filePath, content);
    }

    if (options.skipNpm) {
      return;
    }

    const runCommand = options.runCommand;
    runCommand(
      ["install", "--no-audit", "--no-fund"],
      "Installing dependencies for the new workspace",
    );

    if (plan.database === "prisma" && plan.databaseUrl) {
      ensurePostgresDatabase({
        connectionString: plan.databaseUrl,
        databaseName: plan.details.databaseName,
        root: plan.paths.root,
        log: options.log,
        colors: options.colors,
      });
    }

    if (plan.database === "prisma") {
      const schema = `${plan.details.directory}/prisma/schema.prisma`;
      runCommand(
        ["npx", "prisma", "generate", `--schema=${schema}`],
        `Generating the Prisma Client for ${plan.details.name}`,
      );

      const push = options.tryRunCommand(
        ["npx", "prisma", "db", "push", "--schema=prisma/schema.prisma"],
        "Applying the Prisma schema to Postgres",
        { cwd: path.join(plan.paths.root, plan.details.directory) },
      );

      if (push.exitCode !== 0) {
        const output = push.output || "Prisma db push failed without output.";

        if (/does not exist|P1003|database .*not found/i.test(output)) {
          const createCommand = `docker exec -it my-postgres psql -U postgres -c "CREATE DATABASE ${plan.details.databaseName};"`;
          options.log(
            colors.yellow(
              `⚠ Database ${plan.details.databaseName} does not exist. Create it in Postgres first:`,
            ),
          );
          options.log(colors.yellow(`  CREATE DATABASE ${plan.details.databaseName};`));
          options.log(colors.yellow(`  ${createCommand}`));
        } else {
          options.log(
            colors.yellow("⚠ Prisma db push could not run; check the database connection."),
          );

          for (const line of output.split("\n")) {
            options.log(colors.yellow(`  ${line}`));
          }
        }
      } else {
        options.log(colors.green("✓ Prisma schema applied successfully."));
      }
    }

    runCommand(["run", "build:packages"], "Building shared packages");
    runCommand(
      ["run", "typecheck", "--workspace", plan.details.packageName],
      "Typechecking the generated service",
    );
    runCommand(
      ["run", "build", "--workspace", plan.details.packageName],
      "Building the generated service",
    );
    runCommand(
      ["run", "test", "--workspace", plan.details.packageName],
      "Testing the generated service",
    );
  } catch (error) {
    options.log("");
    options.log("Generation failed. Rolling back changes.");
    rollback(plan, originals, options);
    throw error;
  }
}

function restoreOriginals(originals: ReadonlyMap<string, string | null>): void {
  for (const [filePath, originalContent] of originals) {
    try {
      if (originalContent === null) {
        rmSync(filePath, { force: true });
      } else {
        mkdirSync(path.dirname(filePath), { recursive: true });
        writeFileSync(filePath, originalContent, "utf8");
      }
    } catch (error) {
      console.error(`Could not restore ${filePath}: ${String(error)}`);
    }
  }
}

export function applyArtifactPlan(plan: ArtifactPlan, options: ArtifactApplyOptions): void {
  const packageLockPath = path.join(plan.paths.root, "package-lock.json");
  const originals = new Map<string, string | null>();

  for (const filePath of [...plan.modifications.keys(), ...plan.deletedPaths, packageLockPath]) {
    originals.set(filePath, existsSync(filePath) ? readFileSync(filePath, "utf8") : null);
  }

  const movedDirectories: Array<{ from: string; to: string }> = [];
  let npmRan = false;
  let stepFailure: unknown;

  try {
    for (const [filePath, content] of plan.modifications) {
      writeFileWithParents(filePath, content);
    }

    let moveCounter = 0;

    for (const directoryPath of plan.deletedDirectories) {
      const backupPath = `${directoryPath}.msc-removed-${String(moveCounter)}`;
      moveCounter += 1;
      renameSync(directoryPath, backupPath);
      movedDirectories.push({ from: directoryPath, to: backupPath });
    }

    for (const filePath of plan.deletedPaths) {
      rmSync(filePath, { force: true });
    }

    for (const [filePath, content] of plan.generatedFiles) {
      writeFileWithParents(filePath, content);
    }

    if (!options.skipSteps) {
      for (const step of plan.npmSteps) {
        npmRan = true;
        options.runCommand(step.args, step.description);
      }

      for (const step of plan.verifySteps) {
        options.runCommand(step.args, step.description);
      }
    }

    for (const moved of movedDirectories) {
      rmSync(moved.to, { recursive: true, force: true });
    }
  } catch (error) {
    stepFailure = error;
    options.log("");
    options.log("Operation failed. Rolling back changes.");

    for (const moved of movedDirectories.reverse()) {
      try {
        if (existsSync(moved.from)) {
          rmSync(moved.from, { recursive: true, force: true });
        }

        renameSync(moved.to, moved.from);
      } catch (restoreError) {
        console.error(`Could not restore ${moved.from}: ${String(restoreError)}`);
      }
    }

    restoreOriginals(originals);

    for (const filePath of plan.generatedFiles.keys()) {
      try {
        rmSync(filePath, { force: true });
      } catch (error_) {
        console.error(`Could not remove ${filePath}: ${String(error_)}`);
      }
    }

    const serviceDirectory = plan.serviceDirectory;

    for (const filePath of plan.generatedFiles.keys()) {
      let current = path.dirname(filePath);

      while (current !== serviceDirectory && current.startsWith(serviceDirectory)) {
        try {
          if (!existsSync(current) || readdirSync(current).length > 0) {
            break;
          }

          rmdirSync(current);
        } catch {
          break;
        }

        current = path.dirname(current);
      }
    }

    if (npmRan) {
      try {
        options.runCommand(
          ["install", "--no-audit", "--no-fund"],
          "Restoring dependencies after rollback",
        );
      } catch (error_) {
        console.error(`Dependency restoration failed: ${String(error_)}`);
      }
    }
  }

  if (stepFailure !== undefined) {
    throw stepFailure;
  }
}
