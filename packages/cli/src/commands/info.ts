import {
  findWorkspaceRoot,
  loadServiceRegistry,
  serviceRegistryFileName,
  type RegisteredService,
} from "@microservice-scapfold/config";
import path from "node:path";
import { ArgumentError } from "../args.js";
import type { Command } from "../command.js";

function formatServiceDetail(service: RegisteredService): string {
  const fields: Array<[string, string]> = [
    ["type", service.type],
    ["package", service.packageName],
    ["directory", service.directory],
    ["port", String(service.port)],
    ["internal URL", service.internalUrl],
  ];

  if (service.routePrefix !== undefined) {
    fields.push(["route", service.routePrefix]);
  }

  if (service.envKey !== undefined) {
    fields.push(["environment key", service.envKey]);
  }

  if (service.slug !== undefined) {
    fields.push(["slug", service.slug]);
  }

  fields.push(["database", service.hasDatabase ? (service.databaseName ?? "yes") : "none"]);

  if (service.exposeInDev !== undefined) {
    fields.push(["exposed in dev", service.exposeInDev ? "yes" : "no"]);
  }

  if (service.generated !== undefined) {
    fields.push(["generated", service.generated ? "yes" : "no"]);
  }

  const labelWidth = Math.max(...fields.map(([label]) => label.length));
  return fields.map(([label, value]) => `  ${label.padEnd(labelWidth)}  ${value}`).join("\n");
}

export const infoCommand: Command = {
  name: "info",
  summary: "Show project or service details",
  usage: "info [name] [options]",
  description:
    "Without a name, prints a summary of the project. With a name, prints every registry field of that service.",
  positionals: [
    {
      name: "name",
      description: "Registered service name (for example api-gateway)",
      required: false,
    },
  ],
  options: [{ name: "json", type: "boolean", description: "Print the result as JSON" }],
  examples: ["microservice-create info", "microservice-create info user-service"],
  run(invocation, context) {
    const registry = loadServiceRegistry(context.cwd);
    const root = findWorkspaceRoot(context.cwd);
    const name = invocation.positionals[0];

    if (name === undefined) {
      const gateway = registry.services.find((service) => service.type === "gateway");
      const services = registry.services.filter((service) => service.type === "service");

      if (invocation.options.json === true) {
        context.io.out(
          JSON.stringify(
            {
              root,
              registry: path.join(root, serviceRegistryFileName),
              portRange: registry.portRange,
              gateway: gateway?.name ?? null,
              services: services.map((service) => service.name),
            },
            null,
            2,
          ),
        );
        return 0;
      }

      const lines = [
        `Project root:  ${root}`,
        `Registry:      ${serviceRegistryFileName}`,
        `Port range:    ${registry.portRange.start}-${registry.portRange.end} ` +
          `(auto-assign from ${registry.portRange.assignmentStart})`,
        `Gateway:       ${gateway ? `${gateway.name} (${gateway.port})` : "missing"}`,
        `Services:      ${services.length}`,
        "",
        ...services.map((service) => `  ${service.name}  :${String(service.port)}`),
      ];

      context.io.out(lines.join("\n"));
      return 0;
    }

    const service = registry.services.find((entry) => entry.name === name);

    if (!service) {
      const available = registry.services.map((entry) => entry.name).join(", ");
      throw new ArgumentError(`Unknown service "${name}". Available: ${available}.`);
    }

    if (invocation.options.json === true) {
      context.io.out(JSON.stringify(service, null, 2));
      return 0;
    }

    context.io.out(`${service.name}\n${formatServiceDetail(service)}`);
    return 0;
  },
};
