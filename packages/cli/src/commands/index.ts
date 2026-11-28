import type { Command } from "../command.js";
import { buildCommand } from "./build.js";
import { createCommand } from "./create.js";
import { devCommand } from "./dev.js";
import { doctorCommand } from "./doctor.js";
import { generateCommand } from "./generate.js";
import { infoCommand } from "./info.js";
import { listCommand } from "./list.js";
import { statusCommand } from "./status.js";
import { stopCommand } from "./stop.js";
import { testCommand } from "./test.js";
import { validateCommand } from "./validate.js";

const commands: readonly Command[] = [
  listCommand,
  infoCommand,
  generateCommand,
  createCommand,
  devCommand,
  stopCommand,
  statusCommand,
  buildCommand,
  testCommand,
  validateCommand,
  doctorCommand,
];

export function getCommands(): readonly Command[] {
  return commands;
}

export function getCommand(name: string): Command | undefined {
  return commands.find((command) => command.name === name);
}
