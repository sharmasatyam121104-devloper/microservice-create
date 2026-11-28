import type { Command, CommandContext, CommandInvocation } from "../../command.js";

export interface CliPluginCommandContext {
  readonly pluginName: string;
  readonly command: Command;
  readonly invocation: CommandInvocation;
  readonly context: CommandContext;
}

export interface CliPluginCommandResult {
  readonly pluginName: string;
  readonly command: Command;
  readonly invocation: CommandInvocation;
  readonly exitCode: number;
}

export interface CliPluginErrorContext {
  readonly pluginName: string;
  readonly command?: Command;
  readonly error: unknown;
}

export interface CliPluginHooks {
  beforeCommand?(context: CliPluginCommandContext): void | Promise<void>;
  afterCommand?(context: CliPluginCommandResult): void | Promise<void>;
  onError?(context: CliPluginErrorContext): void | Promise<void>;
}

/**
 * A CLI plugin contributes extra commands and/or lifecycle hooks.
 * Modules loaded from the plugins file must export a CliPlugin as
 * `default` or `plugin`.
 */
export interface CliPlugin {
  readonly name: string;
  readonly version?: string;
  readonly commands?: readonly Command[];
  readonly hooks?: CliPluginHooks;
}

export class PluginError extends Error {
  public readonly pluginName: string;

  public constructor(pluginName: string, message: string) {
    super(`plugin "${pluginName}": ${message}`);
    this.name = "PluginError";
    this.pluginName = pluginName;
  }
}
