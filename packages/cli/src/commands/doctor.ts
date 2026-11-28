import { existsSync } from "node:fs";
import path from "node:path";
import {
  findWorkspaceRoot,
  loadServiceRegistry,
  type ServiceRegistry,
} from "@microservice-scapfold/config";
import type { CliIo, Command } from "../command.js";
import { formatTable } from "../format.js";
import {
  captureCommand,
  readRootPackageJson,
  type RootPackageJson,
} from "../lib/workspace-scripts.js";

type CheckStatus = "ok" | "warn" | "fail" | "skip";

interface DoctorCheck {
  readonly id: string;
  readonly label: string;
  readonly status: CheckStatus;
  readonly detail: string;
}

function flattenDetail(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 200 ? `${flat.slice(0, 197)}...` : flat;
}

function parseMinimum(range: string | undefined): string | undefined {
  if (range === undefined) {
    return undefined;
  }

  const match = /^>=\s*(\d+(?:\.\d+){0,2})/.exec(range.trim());
  return match?.[1];
}

function compareVersions(left: string, right: string): number {
  const leftParts = left.split(".").map((part) => Number.parseInt(part, 10));
  const rightParts = right.split(".").map((part) => Number.parseInt(part, 10));

  for (let index = 0; index < 3; index += 1) {
    const leftPart = Number.isFinite(leftParts[index]) ? (leftParts[index] ?? 0) : 0;
    const rightPart = Number.isFinite(rightParts[index]) ? (rightParts[index] ?? 0) : 0;

    if (leftPart !== rightPart) {
      return leftPart < rightPart ? -1 : 1;
    }
  }

  return 0;
}

function versionCheck(
  id: string,
  label: string,
  current: string,
  range: string | undefined,
): DoctorCheck {
  const minimum = parseMinimum(range);

  if (minimum === undefined) {
    return {
      id,
      label,
      status: range === undefined ? "ok" : "skip",
      detail:
        range === undefined
          ? `${current} (no engines constraint declared)`
          : `${current} (range "${range}" is not a >= minimum; not verified)`,
    };
  }

  if (compareVersions(current, minimum) >= 0) {
    return { id, label, status: "ok", detail: `${current} satisfies >=${minimum}` };
  }

  return {
    id,
    label,
    status: "fail",
    detail: `${current} does not satisfy >=${minimum}`,
  };
}

function registryChecks(
  root: string,
  registry: ServiceRegistry | undefined,
  loadError: string | undefined,
): DoctorCheck[] {
  if (registry === undefined) {
    return [
      {
        id: "serviceRegistry",
        label: "service registry",
        status: "fail",
        detail: flattenDetail(loadError ?? "Service registry could not be loaded."),
      },
      {
        id: "serviceDirectories",
        label: "service directories",
        status: "skip",
        detail: "registry unavailable",
      },
      {
        id: "portConflicts",
        label: "port conflicts",
        status: "skip",
        detail: "registry unavailable",
      },
    ];
  }

  const missing = registry.services.filter(
    (service) => !existsSync(path.join(root, service.directory, "package.json")),
  );

  const ports = new Map<number, string[]>();

  for (const service of registry.services) {
    const names = ports.get(service.port) ?? [];
    names.push(service.name);
    ports.set(service.port, names);
  }

  const duplicates = [...ports.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([port, names]) => `port ${String(port)} used by ${names.join(", ")}`);

  return [
    {
      id: "serviceRegistry",
      label: "service registry",
      status: "ok",
      detail: `${String(registry.services.length)} services`,
    },
    missing.length === 0
      ? {
          id: "serviceDirectories",
          label: "service directories",
          status: "ok",
          detail: `${String(registry.services.length)} directories found`,
        }
      : {
          id: "serviceDirectories",
          label: "service directories",
          status: "fail",
          detail: `missing package.json for ${missing.map((service) => service.name).join(", ")}`,
        },
    duplicates.length === 0
      ? { id: "portConflicts", label: "port conflicts", status: "ok", detail: "none" }
      : {
          id: "portConflicts",
          label: "port conflicts",
          status: "fail",
          detail: duplicates.join("; "),
        },
  ];
}

function collectChecks(root: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [
    { id: "workspaceRoot", label: "workspace root", status: "ok", detail: root },
  ];

  let packageJson: RootPackageJson | undefined;

  try {
    packageJson = readRootPackageJson(root);
  } catch (error) {
    checks.push({
      id: "rootPackageJson",
      label: "root package.json",
      status: "fail",
      detail: flattenDetail(error instanceof Error ? error.message : String(error)),
    });
  }

  checks.push(
    versionCheck("nodeVersion", "node version", process.versions.node, packageJson?.engines?.node),
  );

  const npmCapture = captureCommand("npm", ["--version"], root);

  if (npmCapture.status !== 0) {
    checks.push({
      id: "npmVersion",
      label: "npm version",
      status: "warn",
      detail: "could not run npm --version",
    });
  } else {
    checks.push(
      versionCheck(
        "npmVersion",
        "npm version",
        npmCapture.stdout.trim(),
        packageJson?.engines?.npm,
      ),
    );
  }

  let registry: ServiceRegistry | undefined;
  let loadError: string | undefined;

  try {
    registry = loadServiceRegistry(root);
  } catch (error) {
    loadError = error instanceof Error ? error.message : String(error);
  }

  checks.push(...registryChecks(root, registry, loadError));

  checks.push(
    existsSync(path.join(root, "node_modules"))
      ? {
          id: "dependencies",
          label: "dependencies",
          status: "ok",
          detail: "node_modules present",
        }
      : {
          id: "dependencies",
          label: "dependencies",
          status: "fail",
          detail: "workspace dependencies are not installed; run npm run install:all",
        },
  );

  if (packageJson === undefined) {
    checks.push({
      id: "rootScripts",
      label: "root scripts",
      status: "skip",
      detail: "root package.json unavailable",
    });
  } else {
    const missingScripts = ["build", "test"].filter(
      (script) => packageJson.scripts?.[script] === undefined,
    );

    checks.push(
      missingScripts.length === 0
        ? { id: "rootScripts", label: "root scripts", status: "ok", detail: "build, test" }
        : {
            id: "rootScripts",
            label: "root scripts",
            status: "fail",
            detail: `missing ${missingScripts.join(", ")}`,
          },
    );
  }

  if (existsSync(path.join(root, ".env"))) {
    checks.push({
      id: "environmentFile",
      label: "environment file",
      status: "ok",
      detail: ".env found",
    });
  } else if (existsSync(path.join(root, ".env.example"))) {
    checks.push({
      id: "environmentFile",
      label: "environment file",
      status: "warn",
      detail: "no .env file; copy .env.example to .env",
    });
  } else {
    checks.push({
      id: "environmentFile",
      label: "environment file",
      status: "warn",
      detail: "no .env or .env.example file found",
    });
  }

  const gitCapture = captureCommand("git", ["--version"], root);

  checks.push(
    gitCapture.status === 0
      ? {
          id: "git",
          label: "git",
          status: "ok",
          detail: flattenDetail(gitCapture.stdout) || "available",
        }
      : { id: "git", label: "git", status: "warn", detail: "git is not available (optional)" },
  );

  return checks;
}

function statusTag(status: CheckStatus): string {
  switch (status) {
    case "ok":
      return "ok";
    case "warn":
      return "warn";
    case "fail":
      return "FAIL";
    case "skip":
      return "skip";
  }
}

function summarize(checks: readonly DoctorCheck[]): {
  ok: number;
  warnings: number;
  failed: number;
} {
  return {
    ok: checks.filter((check) => check.status === "ok").length,
    warnings: checks.filter((check) => check.status === "warn").length,
    failed: checks.filter((check) => check.status === "fail").length,
  };
}

function printReport(io: CliIo, root: string | undefined, checks: readonly DoctorCheck[]): void {
  io.out("Microservice doctor");
  io.out("");

  const rows: string[][] = [
    ["STATUS", "CHECK", "DETAIL"],
    ...checks.map((check) => [statusTag(check.status), check.label, check.detail]),
  ];

  io.out(formatTable(rows).join("\n"));
  io.out("");

  const summary = summarize(checks);
  const skipped = checks.filter((check) => check.status === "skip").length;
  const parts = [
    `${String(summary.ok)} ok`,
    `${String(summary.warnings)} warnings`,
    `${String(summary.failed)} failed`,
  ];

  if (skipped > 0) {
    parts.push(`${String(skipped)} skipped`);
  }

  io.out(parts.join(", "));

  if (root === undefined) {
    io.out("Run this command from inside the workspace.");
  }
}

export const doctorCommand: Command = {
  name: "doctor",
  summary: "Check the workspace for common problems",
  usage: "doctor [options]",
  description:
    "Verifies the Node and npm versions, the service registry, service directories, ports, " +
    "installed dependencies, root scripts, and environment files without changing anything.",
  positionals: [],
  options: [{ name: "json", type: "boolean", description: "Print the results as JSON" }],
  examples: ["microservice-create doctor", "microservice-create doctor --json"],
  run(invocation, context) {
    let root: string | undefined;
    let rootError: string | undefined;

    try {
      root = findWorkspaceRoot(context.cwd);
    } catch (error) {
      rootError = flattenDetail(error instanceof Error ? error.message : String(error));
    }

    const checks: DoctorCheck[] =
      root !== undefined
        ? collectChecks(root)
        : [
            {
              id: "workspaceRoot",
              label: "workspace root",
              status: "fail",
              detail: rootError ?? "not found",
            },
          ];

    if (invocation.options.json === true) {
      const summary = summarize(checks);
      context.io.out(JSON.stringify({ root: root ?? null, ...summary, checks }, null, 2));
      return summary.failed > 0 ? 1 : 0;
    }

    printReport(context.io, root, checks);
    return checks.some((check) => check.status === "fail") ? 1 : 0;
  },
};
