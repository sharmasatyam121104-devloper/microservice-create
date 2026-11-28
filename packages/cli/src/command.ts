import type { OptionSpec, OptionValue, PositionalSpec } from "./args.js";

export interface CliIo {
  out(text?: string): void;
  err(text?: string): void;
}

export interface CommandInvocation {
  readonly options: Record<string, OptionValue>;
  readonly positionals: string[];
}

export interface CommandContext {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly io: CliIo;
  readonly isTTY: boolean;
}

export interface Command {
  readonly name: string;
  readonly summary: string;
  readonly usage: string;
  readonly description?: string;
  readonly positionals: readonly PositionalSpec[];
  readonly options: readonly OptionSpec[];
  readonly examples?: readonly string[];
  run(invocation: CommandInvocation, context: CommandContext): Promise<number> | number;
}
