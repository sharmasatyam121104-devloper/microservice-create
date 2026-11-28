import { ArgumentError, parseArguments } from "./args.js";
import type { CliIo, Command } from "./command.js";
import { formatCommandHelp, formatRootHelp } from "./commands/help.js";
import { getCommand, getCommands } from "./commands/index.js";
import { createConsoleIo } from "./io.js";
import { loadPlugins, PluginError, PluginRegistry, type CliPlugin } from "./lib/plugins/index.js";
import { readCliVersion } from "./version.js";

export interface RunOptions {
  readonly argv: readonly string[];
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly io?: CliIo;
  readonly isTTY?: boolean;
  /**
   * Programmatic plugins (tests, embedding). When provided, file-based
   * plugin loading is skipped; set loadPlugins to force both.
   */
  readonly plugins?: readonly CliPlugin[];
  /** Load microservice.plugins.json. Defaults to true when plugins is undefined. */
  readonly loadPlugins?: boolean;
}

function wantsHelp(argv: readonly string[]): boolean {
  for (const token of argv) {
    if (token === "--") {
      break;
    }

    if (token === "-h" || token === "--help") {
      return true;
    }
  }

  return false;
}

function validatePositionals(command: Command, positionals: readonly string[]): void {
  const requiredCount = command.positionals.filter((spec) => spec.required).length;
  const allowsExtra = command.positionals.some((spec) => spec.variadic === true);
  const maximum = allowsExtra ? Number.POSITIVE_INFINITY : command.positionals.length;

  if (positionals.length < requiredCount) {
    throw new ArgumentError(
      `Missing required arguments for "${command.name}". Usage: microservice-create ${command.usage}`,
    );
  }

  if (positionals.length > maximum) {
    throw new ArgumentError(
      `Too many arguments for "${command.name}". Usage: microservice-create ${command.usage}`,
    );
  }
}

export async function run(options: RunOptions): Promise<number> {
  const io = options.io ?? createConsoleIo();
  const cwd = options.cwd ?? process.cwd();
  const env = options.env ?? process.env;
  const isTTY = options.isTTY ?? process.stdin.isTTY === true;
  const argv = [...options.argv];

  const registry = new PluginRegistry();
  let selectedCommand: Command | undefined;

  try {
    const loadFromFiles = options.loadPlugins ?? options.plugins === undefined;
    const toRegister: CliPlugin[] = [...(options.plugins ?? [])];

    if (loadFromFiles) {
      const loaded = await loadPlugins(cwd);
      toRegister.push(...loaded.plugins);

      for (const loadError of loaded.errors) {
        io.err(`plugin warning: ${loadError}`);
      }
    }

    for (const plugin of toRegister) {
      try {
        registry.register(plugin, { builtinCommands: getCommands() });
      } catch (error) {
        if (error instanceof PluginError) {
          io.err(`plugin warning: ${error.message}`);
          continue;
        }

        throw error;
      }
    }

    const resolveCommand = (name: string): Command | undefined =>
      getCommand(name) ?? registry.findCommand(name)?.command;

    const allCommands = (): readonly Command[] => [...getCommands(), ...registry.getCommands()];

    if (argv.length === 0) {
      io.out(formatRootHelp(readCliVersion(), allCommands()));
      return 0;
    }

    const first = argv[0];

    if (first === "-h" || first === "--help") {
      io.out(formatRootHelp(readCliVersion(), allCommands()));
      return 0;
    }

    if (first === "-v" || first === "--version") {
      io.out(readCliVersion());
      return 0;
    }

    if (first === "help") {
      const target = argv[1];

      if (target !== undefined && !target.startsWith("-")) {
        const command = resolveCommand(target);

        if (!command) {
          throw new ArgumentError(`Unknown command "${target}".`);
        }

        io.out(formatCommandHelp(command));
      } else {
        io.out(formatRootHelp(readCliVersion(), allCommands()));
      }

      return 0;
    }

    if (first.startsWith("-")) {
      throw new ArgumentError(`Unknown option "${first}".`);
    }

    const command = resolveCommand(first);

    if (!command) {
      throw new ArgumentError(`Unknown command "${first}". Run "microservice-create --help".`);
    }

    selectedCommand = command;

    const rest = argv.slice(1);

    if (wantsHelp(rest)) {
      io.out(formatCommandHelp(command));
      return 0;
    }

    const parsed = parseArguments(rest, command.options);
    validatePositionals(command, parsed.positionals);

    const invocation = { options: parsed.options, positionals: parsed.positionals };
    const context = { cwd, env, io, isTTY };

    await registry.runBeforeCommand(command, { invocation, context });

    const exitCode = await command.run(invocation, context);

    try {
      await registry.runAfterCommand(command, { invocation, context, exitCode });
    } catch (hookError) {
      io.err(
        `plugin warning: afterCommand hook failed: ${
          hookError instanceof Error ? hookError.message : String(hookError)
        }`,
      );
    }

    return exitCode;
  } catch (error) {
    try {
      await registry.runErrorHooks({ command: selectedCommand, error });
    } catch (hookError) {
      io.err(
        `plugin warning: onError hook failed: ${
          hookError instanceof Error ? hookError.message : String(hookError)
        }`,
      );
    }

    if (error instanceof ArgumentError) {
      io.err(`error: ${error.message}`);
      return 1;
    }

    if (error instanceof PluginError) {
      io.err(`error: ${error.message}`);
      return 1;
    }

    io.err(`error: ${error instanceof Error ? error.message : String(error)}`);

    if (error instanceof Error && env.DEBUG !== undefined) {
      io.err(error.stack ?? "");
    }

    return 1;
  }
}
