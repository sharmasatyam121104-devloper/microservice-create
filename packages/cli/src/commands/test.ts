import { findWorkspaceRoot } from "@microservice-scapfold/config";
import type { Command } from "../command.js";
import { requireRootScript, runNpm } from "../lib/workspace-scripts.js";

export const testCommand: Command = {
  name: "test",
  summary: "Run the workspace tests",
  usage: "test [options]",
  description:
    "Runs the root test script for every package, or a single workspace test run with --workspace.",
  positionals: [],
  options: [
    {
      name: "workspace",
      type: "string",
      description: "Test a single workspace package by name",
      valueLabel: "package",
    },
  ],
  examples: [
    "microservice-create test",
    "microservice-create test --workspace @microservice-scapfold/user-service",
  ],
  run(invocation, context) {
    const root = findWorkspaceRoot(context.cwd);
    const workspace = invocation.options.workspace;
    const args = ["run", "test"];

    if (typeof workspace === "string" && workspace.length > 0) {
      args.push("--workspace", workspace);
    } else {
      requireRootScript(root, "test");
    }

    const status = runNpm(args, root);

    if (status !== 0) {
      throw new Error(`test failed with exit code ${String(status)}.`);
    }

    return 0;
  },
};
