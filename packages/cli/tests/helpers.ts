import type { CliIo } from "../src/command.js";

export interface CapturedIo {
  readonly io: CliIo;
  readonly stdout: string[];
  readonly stderr: string[];
}

export function createCapturedIo(): CapturedIo {
  const stdout: string[] = [];
  const stderr: string[] = [];

  return {
    io: {
      out(text = "") {
        stdout.push(text);
      },
      err(text = "") {
        stderr.push(text);
      },
    },
    stdout,
    stderr,
  };
}

export function stdoutText(capture: CapturedIo): string {
  return capture.stdout.join("\n");
}

export function stderrText(capture: CapturedIo): string {
  return capture.stderr.join("\n");
}
