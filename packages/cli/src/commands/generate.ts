import { ArgumentError } from "../args.js";
import type { Command, CommandContext } from "../command.js";
import {
  artifactTypes,
  generateArtifact,
  generateService,
  isArtifactType,
  parseAuthDatabase,
  promptAuthDatabase,
  type ArtifactType,
  type AuthDatabase,
} from "../lib/generator/index.js";
import { shouldUseColor } from "../lib/console/colors.js";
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

function isAuthServiceName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return normalized === "auth" || normalized === "auth-service";
}

async function resolveAuthDatabase(
  name: string,
  option: unknown,
  hasDatabase: boolean,
  context: CommandContext,
): Promise<AuthDatabase | undefined> {
  const isAuth = isAuthServiceName(name);

  if (!isAuth) {
    if (option !== undefined) {
      throw new ArgumentError("--auth-db is only valid when generating an auth service.");
    }

    return undefined;
  }

  if (!hasDatabase) {
    throw new ArgumentError("An auth service needs a database; remove --no-database.");
  }

  if (typeof option === "string") {
    try {
      return parseAuthDatabase(option);
    } catch (error) {
      throw new ArgumentError(error instanceof Error ? error.message : String(error));
    }
  }

  if (!context.isTTY) {
    throw new ArgumentError(
      "Choose an auth database with --auth-db mongodb or --auth-db prisma when running non-interactively.",
    );
  }

  const session = createInteractiveSession();

  try {
    return await promptAuthDatabase(session.ask);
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
      name: "database",
      type: "boolean",
      defaultValue: true,
      description: "Database-backed service; pass --no-database for a stateless service",
    },
    {
      name: "auth-db",
      type: "string",
      description:
        "Database for an auth service: mongodb (Mongoose) or prisma (PostgreSQL); prompts interactively when omitted",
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
  ],
  examples: [
    "microservice-create generate billing",
    "microservice-create generate service auth",
    "microservice-create generate service auth --auth-db prisma",
    "microservice-create generate audit --no-database",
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

    if (serviceScopeOnly && invocation.options.database === false) {
      throw new ArgumentError("--no-database is only valid when generating a service.");
    }

    if (serviceScopeOnly && invocation.options["dev-expose"] === false) {
      throw new ArgumentError("--no-dev-expose is only valid when generating a service.");
    }

    if (invocation.options["auth-db"] !== undefined && (serviceScopeOnly || removal)) {
      throw new ArgumentError("--auth-db is only valid when generating an auth service.");
    }

    if (type === "service" && !removal) {
      const hasDatabase = invocation.options.database !== false;
      const authDatabase = await resolveAuthDatabase(
        name,
        invocation.options["auth-db"],
        hasDatabase,
        context,
      );

      generateService(
        {
          name,
          port: portOption,
          hasDatabase,
          exposeInDev: invocation.options["dev-expose"] !== false,
          dryRun,
          skipNpm: skipVerify,
          ...(authDatabase ? { authDatabase } : {}),
        },
        {
          cwd: context.cwd,
          log: (text) => context.io.out(text),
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
