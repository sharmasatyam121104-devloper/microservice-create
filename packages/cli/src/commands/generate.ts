import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ArgumentError } from "../args.js";
import type { Command, CommandContext } from "../command.js";
import {
  artifactTypes,
  generateArtifact,
  generateService,
  isArtifactType,
  loadRegistry,
  parseDatabase,
  promptDatabase,
  resolveWorkspacePaths,
  type ArtifactType,
  type DatabaseProvider,
} from "../lib/generator/index.js";
import { shouldUseColor } from "../lib/console/colors.js";
import {
  databaseBaseFromUrl,
  defaultEnvUrl,
  maskUrl,
  readEnvValueFromContent,
  resolveEnvUrl,
  splitDatabaseFromUrl,
  withDatabaseName,
  type EnvPromptValues,
  type EnvUrlKey,
} from "../lib/generator/env-prompts.js";
import {
  normalizeServiceName,
  serviceDatabaseName,
  toDatabaseIdentifier,
} from "../lib/generator/names.js";
import { projectNameFromDirectory } from "../lib/project/create.js";
import { createInteractiveSession } from "../lib/project/wizard.js";

interface GenerateInvocation {
  readonly removal: boolean;
  readonly type: ArtifactType;
  readonly name: string;
}

function parseGenerateArguments(positionals: readonly string[]): GenerateInvocation {
  let tokens = [...positionals];
  let removal = false;

  if (tokens[0] === "remove") {
    removal = true;
    tokens = tokens.slice(1);
  }

  if (tokens.length === 0) {
    throw new ArgumentError(
      removal
        ? 'Missing type and name after "remove". Usage: microservice-create generate remove <type> <name> [options]'
        : "Missing name. Usage: microservice-create generate <name> [options]",
    );
  }

  let type: ArtifactType = "service";
  let rest = tokens;

  if (isArtifactType(tokens[0] ?? "")) {
    type = tokens[0] as ArtifactType;
    rest = tokens.slice(1);
  } else if (removal) {
    throw new ArgumentError(
      `Unknown type "${tokens[0]}" for generate remove. Choose one of: ${artifactTypes.join(", ")}.`,
    );
  }

  const name = rest[0];

  if (name === undefined) {
    throw new ArgumentError(
      `Missing name for the ${type} type. Usage: microservice-create generate ${type} <name> --service <service> [options]`,
    );
  }

  if (rest.length > 1) {
    throw new ArgumentError(
      `Unexpected argument "${rest.slice(1).join(" ")}". Usage: microservice-create generate --help`,
    );
  }

  return { removal, type, name };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

async function resolveDatabase(
  option: unknown,
  context: CommandContext,
): Promise<DatabaseProvider> {
  if (typeof option === "string") {
    try {
      return parseDatabase(option);
    } catch (error) {
      throw new ArgumentError(error instanceof Error ? error.message : String(error));
    }
  }

  if (!context.isTTY) {
    throw new ArgumentError(
      "Choose a database with --db mongodb or --db prisma when running non-interactively.",
    );
  }

  const session = createInteractiveSession();

  try {
    return await promptDatabase(session.ask);
  } finally {
    session.close();
  }
}

export const generateCommand: Command = {
  name: "generate",
  summary: "Generate a service, module, or file",
  usage: "generate [type] <name> [options]",
  description:
    "Creates a service when only a name is given (billing, or service billing). With an explicit " +
    "type it scaffolds one artifact inside an existing service: module, controller, repository, " +
    "validator, middleware, or test (always with --service <service>), or the database config " +
    '(generate database <service>). "generate remove <type> <name>" reverses the same operations, ' +
    'including "remove service <name>". Every change registers with service-registry.json and ' +
    "reuses the service's templates, then typechecks and tests the target service unless " +
    "--no-verify is given.",
  positionals: [
    {
      name: "type-and-name",
      description:
        'Type and name, for example "billing", "module invoice", "database billing", or "remove module invoice"',
      required: true,
      variadic: true,
    },
  ],
  options: [
    {
      name: "service",
      type: "string",
      description:
        "Target service for module, controller, repository, validator, middleware, and test",
      valueLabel: "service",
    },
    {
      name: "port",
      type: "number",
      description: "Use a specific port from the configured range (services only)",
      valueLabel: "number",
    },
    {
      name: "db",
      type: "string",
      description:
        "Database for the service: mongodb (Mongoose) or prisma (PostgreSQL); prompts interactively when omitted",
      valueLabel: "mongodb|prisma",
    },
    {
      name: "dev-expose",
      type: "boolean",
      defaultValue: true,
      description: "Publish the port in docker-compose.dev.yml; --no-dev-expose disables it",
    },
    {
      name: "verify",
      type: "boolean",
      defaultValue: true,
      description: "Run the generated npm steps; --no-verify skips install, typecheck, and tests",
    },
    {
      name: "dry-run",
      type: "boolean",
      description: "Validate and print the plan without changing files",
    },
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
      description: "Skip URL prompts and reuse existing/default values",
    },
  ],
  examples: [
    "microservice-create generate service orders --db mongodb",
    "microservice-create generate service products --db prisma",
    "microservice-create generate service auth --db prisma",
    "microservice-create generate module invoice --service billing",
    "microservice-create generate repository invoice --service billing --dry-run",
    "microservice-create generate database audit",
    "microservice-create generate remove module invoice --service billing",
    "microservice-create generate remove service audit",
  ],
  async run(invocation, context) {
    const { removal, type, name } = parseGenerateArguments(invocation.positionals);
    const dryRun = invocation.options["dry-run"] === true;
    const skipVerify = invocation.options.verify === false;
    const service =
      typeof invocation.options.service === "string" ? invocation.options.service : undefined;
    const portOption =
      typeof invocation.options.port === "number" ? invocation.options.port : undefined;
    const serviceScopeOnly = type !== "service" || removal;

    if (serviceScopeOnly && portOption !== undefined) {
      throw new ArgumentError("--port is only valid when generating a service.");
    }

    if (serviceScopeOnly && invocation.options.db !== undefined) {
      throw new ArgumentError("--db is only valid when generating a service.");
    }

    if (serviceScopeOnly && invocation.options["dev-expose"] === false) {
      throw new ArgumentError("--no-dev-expose is only valid when generating a service.");
    }

    if (type === "service" && !removal) {
      const database = await resolveDatabase(invocation.options.db, context);

      const skipEnvPrompt = invocation.options["skip-env-prompt"] === true || dryRun;
      const log = (text: string) => context.io.out(text);
      const workspaceRoot = resolveWorkspacePaths(context.cwd).root;
      const rootEnvPath = path.join(workspaceRoot, ".env");
      const rootEnvContent = existsSync(rootEnvPath) ? readFileSync(rootEnvPath, "utf8") : "";
      const registry = loadRegistry(path.join(workspaceRoot, "service-registry.json"));
      const session = !skipEnvPrompt && context.isTTY ? createInteractiveSession() : undefined;
      let envValues: EnvPromptValues | undefined;
      let generatedDatabaseName: string | undefined;
      let databaseBase: string | undefined;
      try {
        const ask = session?.ask;
        const dbKey: EnvUrlKey = database === "mongodb" ? "MONGODB_URI" : "DATABASE_URL";
        const shortName = normalizeServiceName(name).baseName;
        const rootDbRaw = readEnvValueFromContent(rootEnvContent, dbKey);
        const fallbackBase = toDatabaseIdentifier(projectNameFromDirectory(workspaceRoot));

        if (registry.databaseBase) {
          databaseBase = toDatabaseIdentifier(registry.databaseBase);
        } else if (rootDbRaw !== undefined && splitDatabaseFromUrl(rootDbRaw).databaseName) {
          databaseBase = databaseBaseFromUrl(rootDbRaw, fallbackBase);
          log(`[INFO] Using the existing database name in root .env as the base: ${databaseBase}.`);
        } else {
          databaseBase = fallbackBase;
        }

        const serviceDbName = serviceDatabaseName(databaseBase, shortName);
        const serverUrl = rootDbRaw
          ? splitDatabaseFromUrl(rootDbRaw).serverUrl
          : defaultEnvUrl(dbKey);
        const defaultServiceUrl = withDatabaseName(dbKey, serverUrl, serviceDbName);
        log(`[INFO] ${shortName} database: ${serviceDbName}`);

        let dbUrl = await resolveEnvUrl({
          key: dbKey,
          ask,
          log,
          providedValue: optionalString(
            invocation.options[database === "mongodb" ? "mongodb-uri" : "database-url"],
          ),
          existingValue: defaultServiceUrl,
          reuseLabel: `${dbKey} for ${shortName}`,
          skipPrompt: skipEnvPrompt,
          isTTY: context.isTTY,
        });
        const finalDbName = splitDatabaseFromUrl(dbUrl).databaseName;
        if (!finalDbName) {
          dbUrl = withDatabaseName(dbKey, dbUrl, serviceDbName);
          generatedDatabaseName = serviceDbName;
          log(`[INFO] Database name added to ${dbKey}: /${serviceDbName}`);
          log(`[OK] Database for ${shortName}: ${serviceDbName}`);
        } else {
          const providedBase = toDatabaseIdentifier(finalDbName);
          const serviceSuffix = toDatabaseIdentifier(shortName);
          generatedDatabaseName = providedBase.endsWith(`_${serviceSuffix}`)
            ? providedBase
            : serviceDatabaseName(providedBase, shortName);
          dbUrl = withDatabaseName(dbKey, dbUrl, generatedDatabaseName);
          if (providedBase !== databaseBase) {
            log(`[INFO] Using database base from ${dbKey}: ${providedBase}.`);
          }
          log(`[OK] Database for ${shortName}: ${generatedDatabaseName}`);
        }

        const redisUrl = await resolveEnvUrl({
          key: "REDIS_URL",
          ask,
          log,
          providedValue: optionalString(invocation.options["redis-url"]),
          existingValue: readEnvValueFromContent(rootEnvContent, "REDIS_URL"),
          skipPrompt: skipEnvPrompt,
          isTTY: context.isTTY,
        });
        envValues =
          database === "mongodb"
            ? { MONGODB_URI: dbUrl, REDIS_URL: redisUrl }
            : { DATABASE_URL: dbUrl, REDIS_URL: redisUrl };
      } finally {
        session?.close();
      }

      generateService(
        {
          name,
          port: portOption,
          database,
          exposeInDev: invocation.options["dev-expose"] !== false,
          dryRun,
          skipNpm: skipVerify,
          envValues,
          databaseName: generatedDatabaseName,
          databaseBase,
        },
        {
          cwd: context.cwd,
          log,
          colors: shouldUseColor(context.env, context.isTTY),
        },
      );

      return 0;
    }

    generateArtifact(
      {
        type,
        name,
        ...(service !== undefined ? { service } : {}),
        removal,
        dryRun,
        skipVerify,
      },
      {
        cwd: context.cwd,
        log: (text) => context.io.out(text),
      },
    );

    return 0;
  },
};
