import { findWorkspaceRoot } from "@microservice-scapfold/config";
import type { Command } from "../command.js";
import { requireRootScript, runNpm } from "../lib/workspace-scripts.js";

export const buildCommand: Command = {
  name: "build",
  summary: "Build the workspace",
  usage: "build [options]",
  description:
    "Runs the root build script for every package, or a single workspace build with --workspace.",
  positionals: [],
  options: [
    {
      name: "workspace",
      type: "string",
      description: "Build a single workspace package by name",
      valueLabel: "package",
    },
  ],
  examples: [
    "microservice-create build",
    "microservice-create build --workspace @microservice-scapfold/user-service",
  ],
  run(invocation, context) {
    const root = findWorkspaceRoot(context.cwd);
    const workspace = invocation.options.workspace;
    const args = ["run", "build"];

    if (typeof workspace === "string" && workspace.length > 0) {
      args.push("--workspace", workspace);
    } else {
      requireRootScript(root, "build");
    }

    const status = runNpm(args, root);

    if (status !== 0) {
      throw new Error(`build failed with exit code ${String(status)}.`);
    }

    return 0;
  },
};
