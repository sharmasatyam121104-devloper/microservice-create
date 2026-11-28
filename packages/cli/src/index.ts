export { ArgumentError, parseArguments } from "./args.js";
export type { OptionSpec, OptionValue, ParsedArguments, PositionalSpec } from "./args.js";
export type { CliIo, Command, CommandContext, CommandInvocation } from "./command.js";
export { run } from "./run.js";
export type { RunOptions } from "./run.js";
export {
  loadPlugins,
  findPluginsFile,
  readPluginEntries,
  pluginsFileName,
  PluginError,
  PluginRegistry,
} from "./lib/plugins/index.js";
export type {
  CliPlugin,
  CliPluginCommandContext,
  CliPluginCommandResult,
  CliPluginErrorContext,
  CliPluginHooks,
  LoadPluginsResult,
  PluginFileEntry,
} from "./lib/plugins/index.js";
