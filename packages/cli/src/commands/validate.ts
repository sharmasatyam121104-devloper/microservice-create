import { findWorkspaceRoot } from "@microservice-scapfold/config";
import type { Command } from "../command.js";
import { readRootPackageJson, runNpm } from "../lib/workspace-scripts.js";

const VALIDATE_SCRIPTS = ["lint", "format:check", "typecheck"] as const;

interface ValidateResult {
  readonly script: string;
  readonly skipped: boolean;
  readonly status: number;
}

export const validateCommand: Command = {
  name: "validate",
  summary: "Validate the workspace without running tests",
  usage: "validate [options]",
  description:
    "Runs the lint, format:check, and typecheck scripts that the root package.json defines. " +
    'Missing scripts are skipped. Tests are not part of this command; run "test" for that.',
  positionals: [],
  options: [],
  examples: ["microservice-create validate"],
  run(_invocation, context) {
    const root = findWorkspaceRoot(context.cwd);
    const packageJson = readRootPackageJson(root);
    const results: ValidateResult[] = [];

    for (const script of VALIDATE_SCRIPTS) {
      if (packageJson.scripts?.[script] === undefined) {
        context.io.out(`Skipping "${script}" (not defined in the root package.json).`);
        results.push({ script, skipped: true, status: 0 });
        continue;
      }

      results.push({ script, skipped: false, status: runNpm(["run", script], root) });
    }

    context.io.out("");
    context.io.out("Validation summary:");

    let failed = 0;

    for (const result of results) {
      if (result.skipped) {
        context.io.out(`  ${result.script}: skipped`);
      } else if (result.status === 0) {
        context.io.out(`  ${result.script}: ok`);
      } else {
        failed += 1;
        context.io.out(`  ${result.script}: failed (exit ${String(result.status)})`);
      }
    }

    if (failed > 0) {
      context.io.out("");
      context.io.out(`${String(failed)} of ${String(results.length)} checks failed.`);
      return 1;
    }

    return 0;
  },
};
