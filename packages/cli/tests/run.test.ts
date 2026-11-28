import path from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/run.js";
import { createCapturedIo, stderrText, stdoutText } from "./helpers.js";

describe("run", () => {
  it("prints root help when no arguments are given", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({ argv: [], io: capture.io });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("Usage:");
    expect(stdoutText(capture)).toContain("Commands:");
    expect(stdoutText(capture)).toContain("list");
    expect(stdoutText(capture)).toContain("info");
  });

  it("prints the package version", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["--version"], io: capture.io });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("prints root help for --help and help", async () => {
    for (const argv of [["--help"], ["-h"], ["help"]]) {
      const capture = createCapturedIo();
      const exitCode = await run({ argv, io: capture.io });

      expect(exitCode).toBe(0);
      expect(stdoutText(capture)).toContain("Usage:");
    }
  });

  it("prints command help for help <command> and <command> --help", async () => {
    for (const argv of [
      ["help", "list"],
      ["list", "--help"],
      ["list", "-h"],
    ]) {
      const capture = createCapturedIo();
      const exitCode = await run({ argv, io: capture.io });

      expect(exitCode).toBe(0);
      expect(stdoutText(capture)).toContain("microservice-create list");
      expect(stdoutText(capture)).toContain("Usage:");
      expect(stdoutText(capture)).toContain("Options:");
    }
  });

  it("fails with a helpful message for unknown commands", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["frobnicate"], io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain('Unknown command "frobnicate"');
  });

  it("fails for unknown options", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["list", "--nope"], io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain('Unknown option "--nope"');
  });

  it("fails for unknown options before the command", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["--json"], io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain('Unknown option "--json"');
  });

  it("reports load failures as errors instead of crashing", async () => {
    const capture = createCapturedIo();
    const filesystemRoot = path.parse(process.cwd()).root;

    const exitCode = await run({
      argv: ["list"],
      cwd: filesystemRoot, // no workspace root above the filesystem root
      io: capture.io,
    });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("error:");
  });
});
