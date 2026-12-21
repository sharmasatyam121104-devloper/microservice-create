import { ArgumentError } from "../args.js";
import type { Command } from "../command.js";
import {
  databaseBaseFromUrl,
  resolveEnvUrl,
  splitDatabaseFromUrl,
  type EnvPromptValues,
} from "../lib/generator/env-prompts.js";
import { serviceDatabaseName, toDatabaseIdentifier } from "../lib/generator/names.js";
import {
  createProject,
  isValidProjectName,
  projectNameFromDirectory,
} from "../lib/project/create.js";
import { createInteractiveSession, runWizard } from "../lib/project/wizard.js";

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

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
    {
      name: "mongodb-uri",
      type: "string",
      description: "MongoDB connection URL to write into .env (skips prompt)",
      valueLabel: "url",
    },
    {
      name: "database-url",
      type: "string",
      description: "PostgreSQL connection URL to write into .env (skips prompt)",
      valueLabel: "url",
    },
    {
      name: "redis-url",
      type: "string",
      description: "Redis connection URL to write into .env (skips prompt)",
      valueLabel: "url",
    },
    {
      name: "skip-env-prompt",
      type: "boolean",
      description: "Skip URL prompts and use localhost defaults",
    },
  ],
  examples: [
    "microservice-create create",
    "microservice-create create .",
    "microservice-create create my-app --yes",
    "microservice-create create my-app --no-install --dry-run",
    "microservice-create create my-app --yes --skip-env-prompt",
    "microservice-create create my-app --mongodb-uri mongodb+srv://user:pass@cluster.mongodb.net/mydb --redis-url redis://default:pass@host:6379",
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

    const skipEnvPrompt =
      invocation.options["skip-env-prompt"] === true || invocation.options["dry-run"] === true;
    const providedMongo = optionalString(invocation.options["mongodb-uri"]);
    const providedDatabase = optionalString(invocation.options["database-url"]);
    const providedRedis = optionalString(invocation.options["redis-url"]);
    const log = (text: string) => context.io.out(text);
    const projectBase = toDatabaseIdentifier(name);

    let envValues: EnvPromptValues | undefined;
    let databaseBase = projectBase;
    if (!invocation.options["dry-run"]) {
      let dbChoice: "mongodb" | "prisma" | undefined;
      if (providedMongo) dbChoice = "mongodb";
      else if (providedDatabase) dbChoice = "prisma";
      else if (skipEnvPrompt) dbChoice = "mongodb";

      const session =
        !skipEnvPrompt && context.isTTY && !dbChoice ? createInteractiveSession() : undefined;
      try {
        const ask = session?.ask;
        if (!dbChoice) {
          if (ask) {
            log("[INFO] Which database will your first service use?");
            log("[INFO] 1) MongoDB (Mongoose)");
            log("[INFO] 2) PostgreSQL (Prisma)");
            const answer = (await ask("[INFO] Select database (1/2) [1]: ")).trim();
            dbChoice =
              answer === "2" ||
              answer.toLowerCase() === "postgres" ||
              answer.toLowerCase() === "postgresql" ||
              answer.toLowerCase() === "prisma"
                ? "prisma"
                : "mongodb";
          } else {
            dbChoice = "mongodb";
          }
        }

        const session2 =
          !skipEnvPrompt && context.isTTY ? (session ?? createInteractiveSession()) : undefined;
        const ask2 = session2?.ask;
        try {
          if (dbChoice === "prisma") {
            const databaseUrlRaw = await resolveEnvUrl({
              key: "DATABASE_URL",
              ask: ask2,
              log,
              providedValue: providedDatabase,
              skipPrompt: skipEnvPrompt,
              isTTY: context.isTTY,
            });
            databaseBase = databaseBaseFromUrl(databaseUrlRaw, projectBase);
            const serverUrl = splitDatabaseFromUrl(databaseUrlRaw).serverUrl;
            log(
              `[INFO] Base database name: ${databaseBase}. Service databases use ${databaseBase}_<service> (example: ${serviceDatabaseName(databaseBase, "auth")}).`,
            );
            const redisUrl = await resolveEnvUrl({
              key: "REDIS_URL",
              ask: ask2,
              log,
              providedValue: providedRedis,
              skipPrompt: skipEnvPrompt,
              isTTY: context.isTTY,
            });
            envValues = { DATABASE_URL: serverUrl, REDIS_URL: redisUrl };
          } else {
            const mongodbUriRaw = await resolveEnvUrl({
              key: "MONGODB_URI",
              ask: ask2,
              log,
              providedValue: providedMongo,
              skipPrompt: skipEnvPrompt,
              isTTY: context.isTTY,
            });
            databaseBase = databaseBaseFromUrl(mongodbUriRaw, projectBase);
            const serverUrl = splitDatabaseFromUrl(mongodbUriRaw).serverUrl;
            log(
              `[INFO] Base database name: ${databaseBase}. Service databases use ${databaseBase}_<service> (example: ${serviceDatabaseName(databaseBase, "auth")}).`,
            );
            const redisUrl = await resolveEnvUrl({
              key: "REDIS_URL",
              ask: ask2,
              log,
              providedValue: providedRedis,
              skipPrompt: skipEnvPrompt,
              isTTY: context.isTTY,
            });
            envValues = { MONGODB_URI: serverUrl, REDIS_URL: redisUrl };
          }
        } finally {
          if (session2 && session2 !== session) session2.close();
        }
      } finally {
        session?.close();
      }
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
        envValues,
        databaseBase,
      },
      {
        cwd: context.cwd,
        log,
      },
    );

    return 0;
  },
};
