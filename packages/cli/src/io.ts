import type { CliIo } from "./command.js";

export function createConsoleIo(): CliIo {
  return {
    out(text = "") {
      console.log(text);
    },
    err(text = "") {
      console.error(text);
    },
  };
}
