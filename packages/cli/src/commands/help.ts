import type { OptionSpec } from "../args.js";
import type { Command } from "../command.js";

function formatOptionLabel(spec: OptionSpec): string {
  const shortLabel = spec.short !== undefined ? `-${spec.short}, ` : "";
  const valueLabel = spec.type === "boolean" ? "" : ` <${spec.valueLabel ?? spec.type}>`;
  return `${shortLabel}--${spec.name}${valueLabel}`;
}

export function formatRootHelp(version: string, commands: readonly Command[]): string {
  const nameWidth = Math.max(...commands.map((command) => command.name.length));

  return [
    `microservice-create ${version}`,
    "",
    "Usage:",
    "  microservice-create <command> [options]",
    "",
    "Commands:",
    ...commands.map((command) => `  ${command.name.padEnd(nameWidth)}  ${command.summary}`),
    "",
    "Options:",
    "  -h, --help     Show help",
    "  -v, --version  Show version",
    "",
    'Run "microservice-create <command> --help" for command details.',
  ].join("\n");
}

export function formatCommandHelp(command: Command): string {
  const lines = [
    `microservice-create ${command.name} - ${command.summary}`,
    "",
    "Usage:",
    `  microservice-create ${command.usage}`,
  ];

  if (command.description !== undefined) {
    lines.push("", command.description);
  }

  if (command.positionals.length > 0) {
    const nameWidth = Math.max(...command.positionals.map((spec) => spec.name.length));
    lines.push("", "Arguments:");

    for (const spec of command.positionals) {
      const suffix = spec.required ? "" : " (optional)";
      lines.push(`  ${spec.name.padEnd(nameWidth)}  ${spec.description}${suffix}`);
    }
  }

  if (command.options.length > 0) {
    const labels = command.options.map(formatOptionLabel);
    const helpLabel = "-h, --help";
    const labelWidth = Math.max(...labels.map((label) => label.length), helpLabel.length);
    lines.push("", "Options:");

    command.options.forEach((spec, index) => {
      lines.push(`  ${(labels[index] ?? "").padEnd(labelWidth)}  ${spec.description}`);
    });

    lines.push(`  ${helpLabel.padEnd(labelWidth)}  Show help`);
  }

  if (command.examples !== undefined && command.examples.length > 0) {
    lines.push("", "Examples:");

    for (const example of command.examples) {
      lines.push(`  ${example}`);
    }
  }

  return lines.join("\n");
}
