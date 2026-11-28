import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { run } from "../src/run.js";
import { createCapturedIo, stderrText, stdoutText } from "./helpers.js";

vi.mock("node:child_process", () => ({ spawnSync: vi.fn(() => ({ status: 0 })) }));

const spawnMock = vi.mocked(spawnSync);
const fixtureRoots: string[] = [];

interface FixtureOptions {
  readonly scripts?: Record<string, string>;
  readonly engines?: Record<string, string>;
  readonly ghostDirectory?: boolean;
  readonly env?: boolean;
  readonly envExample?: boolean;
}

function createWorkspaceFixture(options: FixtureOptions = {}): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "msc-doctor-"));
  fixtureRoots.push(root);

  writeFileSync(
    path.join(root, "package.json"),
    `${JSON.stringify(
      {
        name: "doctor-fixture",
        private: true,
        type: "module",
        workspaces: ["apps/*"],
        engines: options.engines ?? { node: ">=22.15.0", npm: ">=10.0.0" },
        scripts: options.scripts ?? { build: "node --version", test: "node --version" },
      },
      null,
      2,
    )}\n`,
  );

  const serviceDirectory =
    options.ghostDirectory === true ? "apps/services/ghost" : "apps/api-gateway";

  writeFileSync(
    path.join(root, "service-registry.json"),
    `${JSON.stringify(
      {
        version: 1,
        portRange: { start: 3000, assignmentStart: 4004, end: 4010 },
        services: [
          {
            name: "api-gateway",
            type: "gateway",
            packageName: "@microservice-scapfold/api-gateway",
            directory: serviceDirectory,
            port: 4000,
            internalUrl: "http://api-gateway:4000",
            public: true,
            hasDatabase: false,
          },
        ],
      },
      null,
      2,
    )}\n`,
  );

  if (options.ghostDirectory !== true) {
    mkdirSync(path.join(root, serviceDirectory), { recursive: true });
    writeFileSync(path.join(root, serviceDirectory, "package.json"), '{\n  "name": "fixture"\n}\n');
  }

  mkdirSync(path.join(root, "node_modules"), { recursive: true });

  if (options.env !== false) {
    writeFileSync(path.join(root, ".env"), "NODE_ENV=development\n");
  }

  if (options.envExample === true) {
    writeFileSync(path.join(root, ".env.example"), "NODE_ENV=development\n");
  }

  return root;
}

beforeEach(() => {
  spawnMock.mockReset();
  spawnMock.mockReturnValue({
    status: 0,
    stdout: "11.9.0\n",
  } as unknown as ReturnType<typeof spawnSync>);
});

afterEach(() => {
  while (fixtureRoots.length > 0) {
    const root = fixtureRoots.pop();
    rmSync(root, { recursive: true, force: true });
  }
});

describe("build and test commands", () => {
  it("build runs the root build script", async () => {
    const root = createWorkspaceFixture();
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["build"], cwd: root, io: capture.io });

    expect(exitCode).toBe(0);
    expect(spawnMock).toHaveBeenCalledWith(
      "npm",
      ["run", "build"],
      expect.objectContaining({ cwd: root }),
    );
  });

  it("build targets a single workspace with --workspace", async () => {
    const root = createWorkspaceFixture({ scripts: { other: "node --version" } });
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["build", "--workspace", "@microservice-scapfold/user-service"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(spawnMock).toHaveBeenCalledWith(
      "npm",
      ["run", "build", "--workspace", "@microservice-scapfold/user-service"],
      expect.objectContaining({ cwd: root }),
    );
  });

  it("build fails when the root script is missing", async () => {
    const root = createWorkspaceFixture({ scripts: { other: "node --version" } });
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["build"], cwd: root, io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain('The root package.json has no "build" script.');
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("build reports npm failures", async () => {
    const root = createWorkspaceFixture();
    spawnMock.mockReturnValueOnce({ status: 2 } as unknown as ReturnType<typeof spawnSync>);
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["build"], cwd: root, io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("build failed with exit code 2.");
  });

  it("test runs the root test script", async () => {
    const root = createWorkspaceFixture();
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["test"], cwd: root, io: capture.io });

    expect(exitCode).toBe(0);
    expect(spawnMock).toHaveBeenCalledWith(
      "npm",
      ["run", "test"],
      expect.objectContaining({ cwd: root }),
    );
  });

  it("test fails when the root script is missing", async () => {
    const root = createWorkspaceFixture({ scripts: {} });
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["test"], cwd: root, io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain('The root package.json has no "test" script.');
  });
});

describe("validate command", () => {
  it("runs lint, format:check, and typecheck and reports failures", async () => {
    const root = createWorkspaceFixture({
      scripts: { lint: "x", "format:check": "x", typecheck: "x" },
    });
    spawnMock
      .mockReturnValueOnce({ status: 0 } as unknown as ReturnType<typeof spawnSync>)
      .mockReturnValueOnce({ status: 1 } as unknown as ReturnType<typeof spawnSync>)
      .mockReturnValueOnce({ status: 0 } as unknown as ReturnType<typeof spawnSync>);
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["validate"], cwd: root, io: capture.io });

    expect(exitCode).toBe(1);
    expect(spawnMock).toHaveBeenCalledTimes(3);
    expect(stdoutText(capture)).toContain("lint: ok");
    expect(stdoutText(capture)).toContain("format:check: failed (exit 1)");
    expect(stdoutText(capture)).toContain("typecheck: ok");
    expect(stdoutText(capture)).toContain("1 of 3 checks failed.");
  });

  it("skips scripts that the root package.json does not define", async () => {
    const root = createWorkspaceFixture({ scripts: { typecheck: "x" } });
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["validate"], cwd: root, io: capture.io });

    expect(exitCode).toBe(0);
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(stdoutText(capture)).toContain(
      'Skipping "lint" (not defined in the root package.json).',
    );
    expect(stdoutText(capture)).toContain("lint: skipped");
    expect(stdoutText(capture)).toContain("format:check: skipped");
    expect(stdoutText(capture)).toContain("typecheck: ok");
  });
});

describe("doctor command", () => {
  it("reports a healthy workspace", async () => {
    const root = createWorkspaceFixture();
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["doctor"], cwd: root, io: capture.io });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("Microservice doctor");
    expect(stdoutText(capture)).toContain("node version");
    expect(stdoutText(capture)).toContain("service registry");
    expect(stdoutText(capture)).toContain("1 services");
    expect(stdoutText(capture)).toContain("0 failed");
    expect(stdoutText(capture)).not.toContain("FAIL");
  });

  it("warns about a missing .env file without failing", async () => {
    const root = createWorkspaceFixture({ env: false, envExample: true });
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["doctor"], cwd: root, io: capture.io });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("no .env file; copy .env.example to .env");
    expect(stdoutText(capture)).toContain("1 warnings");
    expect(stdoutText(capture)).toContain("0 failed");
  });

  it("fails when a service directory is missing", async () => {
    const root = createWorkspaceFixture({ ghostDirectory: true });
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["doctor"], cwd: root, io: capture.io });

    expect(exitCode).toBe(1);
    expect(stdoutText(capture)).toContain("FAIL");
    expect(stdoutText(capture)).toContain("missing package.json for api-gateway");
    expect(stdoutText(capture)).toContain("1 failed");
  });

  it("fails when the directory is not inside a workspace", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "msc-doctor-empty-"));
    fixtureRoots.push(root);
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["doctor"], cwd: root, io: capture.io });

    expect(exitCode).toBe(1);
    expect(stdoutText(capture)).toContain("FAIL");
    expect(stdoutText(capture)).toContain("Run this command from inside the workspace.");
  });

  it("prints machine-readable results with --json", async () => {
    const root = createWorkspaceFixture();
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["doctor", "--json"], cwd: root, io: capture.io });

    expect(exitCode).toBe(0);

    const report = JSON.parse(stdoutText(capture)) as {
      root: string;
      ok: number;
      warnings: number;
      failed: number;
      checks: Array<{ id: string; status: string }>;
    };

    expect(report.root).toBe(root);
    expect(report.failed).toBe(0);
    expect(report.ok).toBeGreaterThanOrEqual(8);
    expect(report.checks.some((check) => check.id === "serviceRegistry")).toBe(true);
    expect(report.checks.every((check) => check.status !== "fail")).toBe(true);
  });
});
