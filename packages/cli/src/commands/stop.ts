import { findWorkspaceRoot } from "@microservice-scapfold/config";
import type { Command } from "../command.js";
import { stopStack } from "../lib/process/manager.js";

export const stopCommand: Command = {
  name: "stop",
  summary: "Stop the tracked development stack",
  usage: "stop [options]",
  description:
    "Delegates to the existing stop:all root script, which terminates the tracked " +
    "development runner and reports any service ports that are still in use.",
  positionals: [],
  options: [],
  examples: ["microservice-create stop"],
  run(_invocation, context) {
    const root = findWorkspaceRoot(context.cwd);
    const status = stopStack(root);

    if (status !== 0) {
      throw new Error(`stop:all failed with exit code ${String(status)}.`);
    }

    return 0;
  },
};
