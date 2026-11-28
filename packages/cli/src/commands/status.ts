import { findWorkspaceRoot } from "@microservice-scapfold/config";
import type { Command } from "../command.js";
import { formatTable } from "../format.js";
import { collectStatus } from "../lib/process/manager.js";

export const statusCommand: Command = {
  name: "status",
  summary: "Show development stack status",
  usage: "status [options]",
  description:
    "Reports whether the tracked development runner is alive and which registered " +
    "service ports currently have a listener, without changing anything.",
  positionals: [],
  options: [{ name: "json", type: "boolean", description: "Print the status as JSON" }],
  examples: ["microservice-create status", "microservice-create status --json"],
  async run(invocation, context) {
    const root = findWorkspaceRoot(context.cwd);
    const status = await collectStatus(root);

    if (invocation.options.json === true) {
      context.io.out(JSON.stringify(status, null, 2));
      return 0;
    }

    context.io.out("Development stack status");
    context.io.out("");
    context.io.out(
      status.stateFilePresent
        ? `State file: present${status.runnerPid !== undefined ? ` (runner PID ${String(status.runnerPid)})` : ""} - ${
            status.runnerAlive ? "runner alive" : "runner stopped"
          }`
        : "State file: absent (no project-managed stack tracked)",
    );

    if (status.startedAt !== undefined) {
      context.io.out(`Started at: ${status.startedAt}`);
    }

    context.io.out("");

    const rows: string[][] = [
      ["SERVICE", "PORT", "STATE"],
      ...status.rows.map((row) => [
        row.name,
        String(row.port),
        row.running ? "listening" : "stopped",
      ]),
    ];

    context.io.out(formatTable(rows).join("\n"));

    const listening = status.rows.filter((row) => row.running).length;
    context.io.out("");
    context.io.out(`${String(listening)} of ${String(status.rows.length)} services are listening.`);

    return 0;
  },
};
