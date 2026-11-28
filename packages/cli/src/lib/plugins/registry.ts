import type { Command, CommandContext, CommandInvocation } from "../../command.js";
import { PluginError, type CliPlugin } from "./types.js";

interface RegisteredCommand {
  readonly command: Command;
  readonly pluginName: string;
}

export interface RegisterOptions {
  /** Built-in commands a plugin may never shadow. */
  readonly builtinCommands?: readonly Command[];
}

export interface HookInvocation {
  readonly invocation: CommandInvocation;
  readonly context: CommandContext;
}

/**
 * Holds registered plugins, validates them (unique names, no command
 * shadowing), and exposes merged lookups plus hook execution.
 */
export class PluginRegistry {
  private readonly plugins: CliPlugin[] = [];
  private readonly commands = new Map<string, RegisteredCommand>();

  public get size(): number {
    return this.plugins.length;
  }

  public register(plugin: CliPlugin, options: RegisterOptions = {}): void {
    if (typeof plugin.name !== "string" || plugin.name.trim().length === 0) {
      throw new PluginError(String(plugin.name), "plugin name must be a non-empty string.");
    }

    if (this.plugins.some((existing) => existing.name === plugin.name)) {
      throw new PluginError(plugin.name, "a plugin with this name is already registered.");
    }

    if (plugin.hooks !== undefined && typeof plugin.hooks !== "object") {
      throw new PluginError(plugin.name, "hooks must be an object.");
    }

    const builtinNames = new Set((options.builtinCommands ?? []).map((command) => command.name));

    for (const command of plugin.commands ?? []) {
      if (typeof command.name !== "string" || command.name.trim().length === 0) {
        throw new PluginError(plugin.name, "every command must have a non-empty name.");
      }

      if (builtinNames.has(command.name)) {
        throw new PluginError(
          plugin.name,
          `command "${command.name}" conflicts with a built-in command.`,
        );
      }

      const existing = this.commands.get(command.name);

      if (existing !== undefined) {
        throw new PluginError(
          plugin.name,
          `command "${command.name}" conflicts with a command from plugin "${existing.pluginName}".`,
        );
      }
    }

    for (const command of plugin.commands ?? []) {
      this.commands.set(command.name, { command, pluginName: plugin.name });
    }

    this.plugins.push(plugin);
  }

  /** Plugin-contributed commands in registration order. */
  public getCommands(): readonly Command[] {
    return [...this.commands.values()].map((entry) => entry.command);
  }

  public findCommand(name: string): { command: Command; pluginName: string } | undefined {
    return this.commands.get(name);
  }

  /** Runs the owning plugin's beforeCommand hook. Errors fail the CLI run. */
  public async runBeforeCommand(command: Command, input: HookInvocation): Promise<void> {
    const hooks = this.hooksFor(command);

    if (hooks?.beforeCommand !== undefined) {
      await hooks.beforeCommand({
        pluginName: this.ownerName(command) ?? "",
        command,
        invocation: input.invocation,
        context: input.context,
      });
    }
  }

  /** Runs the owning plugin's afterCommand hook. */
  public async runAfterCommand(
    command: Command,
    input: HookInvocation & { readonly exitCode: number },
  ): Promise<void> {
    const hooks = this.hooksFor(command);

    if (hooks?.afterCommand !== undefined) {
      await hooks.afterCommand({
        pluginName: this.ownerName(command) ?? "",
        command,
        invocation: input.invocation,
        exitCode: input.exitCode,
      });
    }
  }

  /**
   * Runs onError hooks for the owning plugin (when the failing command is
   * plugin-owned) plus every command-less observer plugin. Plugins that own
   * other commands are not notified about commands they do not own.
   */
  public async runErrorHooks(input: {
    readonly command?: Command;
    readonly error: unknown;
  }): Promise<void> {
    const owner = input.command !== undefined ? this.ownerName(input.command.name) : undefined;

    for (const plugin of this.plugins) {
      if (plugin.hooks?.onError === undefined) {
        continue;
      }

      const isOwner = owner !== undefined && owner === plugin.name;
      const isObserver = (plugin.commands ?? []).length === 0;

      if (!isOwner && !isObserver) {
        continue;
      }

      await plugin.hooks.onError({
        pluginName: plugin.name,
        command: input.command,
        error: input.error,
      });
    }
  }

  private ownerName(command: Command | string): string | undefined {
    const name = typeof command === "string" ? command : command.name;
    return this.commands.get(name)?.pluginName;
  }

  private hooksFor(command: Command): CliPlugin["hooks"] {
    const owner = this.ownerName(command);

    if (owner === undefined) {
      return undefined;
    }

    return this.plugins.find((plugin) => plugin.name === owner)?.hooks;
  }
}
