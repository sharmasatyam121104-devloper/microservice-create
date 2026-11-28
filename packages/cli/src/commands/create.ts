import { ArgumentError } from "../args.js";
import type { Command } from "../command.js";
import {
  createProject,
  isValidProjectName,
  projectNameFromDirectory,
} from "../lib/project/create.js";
import { createInteractiveSession, runWizard } from "../lib/project/wizard.js";

export const createCommand: Command = {
  name: "create",
  summary: "Create a new microservices project",
  usage: "create [name] [options]",
  description:
    "Scaffolds a complete microservices project: gateway, shared packages, process " +
    "scripts, service registry, Compose files, and the CLI. Without --yes and with a " +
    "terminal attached, the command asks for the missing choices interactively.",
  positionals: [
    {
      name: "name",
      description: 'Project name, or "." to scaffold in the current directory',
      required: false,
    },
  ],
  options: [
    {
      name: "dir",
      type: "string",
      description: "Target directory (defaults to ./<name>)",
      valueLabel: "path",
    },
    {
      name: "install",
      type: "boolean",
      description: "Install dependencies and build packages; --no-install skips",
    },
    {
      name: "git",
      type: "boolean",
      description: "Initialize a git repository; --no-git skips",
    },
    { name: "yes", type: "boolean", description: "Accept defaults without prompting" },
    { name: "dry-run", type: "boolean", description: "Print the plan without writing files" },
  ],
  examples: [
    "microservice-create create",
    "microservice-create create .",
    "microservice-create create my-app --yes",
    "microservice-create create my-app --no-install --dry-run",
  ],
  async run(invocation, context) {
    const yes = invocation.options.yes === true;
    const positionalName = invocation.positionals[0];
    const useCurrentDirectory = positionalName === ".";
    let name = useCurrentDirectory ? projectNameFromDirectory(context.cwd) : positionalName;
    let install =
      typeof invocation.options.install === "boolean" ? invocation.options.install : undefined;
    let git = typeof invocation.options.git === "boolean" ? invocation.options.git : undefined;

    if (
      !yes &&
      context.isTTY &&
      (name === undefined || useCurrentDirectory || install === undefined || git === undefined)
    ) {
      const session = createInteractiveSession();

      try {
        const answers = await runWizard(session.ask, {
          defaultName: name ?? "my-microservices",
        });
        name = name === undefined || useCurrentDirectory ? answers.projectName : name;
        install = install ?? answers.install;
        git = git ?? answers.git;
      } finally {
        session.close();
      }
    }

    if (name === undefined) {
      throw new ArgumentError(
        "Project name is required. Pass a name, run interactively, or use --yes with a name.",
      );
    }

    if (!isValidProjectName(name)) {
      throw new ArgumentError(
        "Project names must start with a letter and contain only lowercase letters, numbers, and hyphens.",
      );
    }

    createProject(
      {
        name,
        directory: useCurrentDirectory
          ? context.cwd
          : typeof invocation.options.dir === "string"
            ? invocation.options.dir
            : undefined,
        install: install ?? true,
        git: git ?? false,
        dryRun: invocation.options["dry-run"] === true,
      },
      {
        cwd: context.cwd,
        log: (text) => context.io.out(text),
      },
    );

    return 0;
  },
};
