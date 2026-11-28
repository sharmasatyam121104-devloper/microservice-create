import { loadServiceRegistry } from "@microservice-scapfold/config";
import type { Command } from "../command.js";
import { formatTable } from "../format.js";

export const listCommand: Command = {
  name: "list",
  summary: "List registered services",
  usage: "list [options]",
  description: "Prints every entry of service-registry.json with its port, route, and database.",
  positionals: [],
  options: [{ name: "json", type: "boolean", description: "Print the entries as JSON" }],
  examples: ["microservice-create list", "microservice-create list --json"],
  run(invocation, context) {
    const registry = loadServiceRegistry(context.cwd);

    if (invocation.options.json === true) {
      context.io.out(JSON.stringify(registry.services, null, 2));
      return 0;
    }

    const rows: string[][] = [
      ["NAME", "TYPE", "PORT", "ROUTE", "DATABASE"],
      ...registry.services.map((service) => [
        service.name,
        service.type,
        String(service.port),
        service.routePrefix ?? "-",
        service.hasDatabase ? (service.databaseName ?? "yes") : "no",
      ]),
    ];

    context.io.out(formatTable(rows).join("\n"));
    return 0;
  },
};
