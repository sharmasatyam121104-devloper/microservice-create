import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createProject } from "../src/lib/project/create.js";
import { runWizard } from "../src/lib/project/wizard.js";
import { run } from "../src/run.js";
import { createCapturedIo, stderrText, stdoutText } from "./helpers.js";

const temporaryDirectories: string[] = [];

function createTemporaryDirectory(): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), "msc-create-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop();
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("createProject", () => {
  it("prints a dry-run plan without writing files", () => {
    const cwd = createTemporaryDirectory();
    const logs: string[] = [];

    const result = createProject(
      { name: "dryproj", install: false, git: false, dryRun: true },
      { cwd, log: (text) => logs.push(text) },
    );

    expect(result.applied).toBe(false);
    expect(existsSync(path.join(cwd, "dryproj"))).toBe(false);
    expect(logs.join("\n")).toContain('Project plan for "dryproj"');
    expect(logs.join("\n")).toContain("Dry run: would create");
    expect(logs.join("\n")).toContain("No files were changed.");
  });

  it("scaffolds a complete project without services or artifacts", () => {
    const cwd = createTemporaryDirectory();
    const logs: string[] = [];

    const result = createProject(
      { name: "freshproj", install: false, git: false, dryRun: false },
      { cwd, log: (text) => logs.push(text) },
    );

    const target = path.join(cwd, "freshproj");
    expect(result.applied).toBe(true);
    expect(result.targetDirectory).toBe(target);
    expect(result.fileCount).toBeGreaterThan(100);

    const packageJson = JSON.parse(readFileSync(path.join(target, "package.json"), "utf8")) as {
      name: string;
      scripts: Record<string, string>;
    };
    expect(packageJson.name).toBe("freshproj");
    expect(packageJson.scripts["dev:all"]).toBe(
      "node scripts/show-service-urls.mjs all && node scripts/dev-all.mjs",
    );
    expect(existsSync(path.join(target, "scripts/show-service-urls.mjs"))).toBe(true);

    const registry = JSON.parse(
      readFileSync(path.join(target, "service-registry.json"), "utf8"),
    ) as {
      services: Array<{ name: string }>;
    };
    expect(registry.services).toHaveLength(1);
    expect(registry.services[0]?.name).toBe("api-gateway");

    const compose = readFileSync(path.join(target, "docker-compose.yml"), "utf8");
    expect(compose).toContain("name: freshproj");
    expect(compose).toContain("# BEGIN GENERATED SERVICES");
    expect(compose).toContain("# END GENERATED GATEWAY DEPENDENCIES");

    const composeDev = readFileSync(path.join(target, "docker-compose.dev.yml"), "utf8");
    expect(composeDev).toContain("name: freshproj");

    const envExample = readFileSync(path.join(target, ".env.example"), "utf8").replaceAll(
      "\r\n",
      "\n",
    );
    expect(envExample).toContain(
      "# BEGIN GENERATED GATEWAY SERVICE URLS\n# END GENERATED GATEWAY SERVICE URLS",
    );
    expect(envExample).not.toContain("AUTH_SERVICE_URL");
    expect(envExample).toContain("JWT_SECRET=dev-only-jwt-secret-change-me-before-production");

    const environment = readFileSync(path.join(target, ".env"), "utf8");
    const jwtSecret = environment.match(/^JWT_SECRET=(.+)$/m)?.[1] ?? "";
    expect(jwtSecret).toMatch(/^[0-9a-f]{96}$/);
    expect(jwtSecret).not.toBe("dev-only-jwt-secret-change-me-before-production");

    const readme = readFileSync(path.join(target, "README.md"), "utf8");
    expect(readme).toContain("# freshproj");

    expect(existsSync(path.join(target, "apps/api-gateway/src/app.ts"))).toBe(true);
    expect(existsSync(path.join(target, "packages/config/src/index.ts"))).toBe(true);
    expect(existsSync(path.join(target, "scripts/stop-all.mjs"))).toBe(true);
    expect(existsSync(path.join(target, "tsconfig.json"))).toBe(true);

    expect(existsSync(path.join(target, "apps/services"))).toBe(false);
    expect(existsSync(path.join(target, "node_modules"))).toBe(false);
    expect(existsSync(path.join(target, "packages/cli/dist"))).toBe(false);

    const gatewayDockerfile = readFileSync(
      path.join(target, "apps/api-gateway/Dockerfile"),
      "utf8",
    );
    expect(gatewayDockerfile).toContain("COPY packages/cli/package.json packages/cli/package.json");
    expect(gatewayDockerfile).not.toContain("apps/services/auth-service");

    expect(logs.join("\n")).toContain('Created project "freshproj"');
  });

  it("creates into a pre-existing empty directory", () => {
    const cwd = createTemporaryDirectory();
    const target = path.join(cwd, "existing");
    mkdirSync(target);

    const result = createProject(
      { name: "existing", install: false, git: false, dryRun: false },
      { cwd, log: () => undefined },
    );

    expect(result.applied).toBe(true);
    expect(existsSync(path.join(target, "package.json"))).toBe(true);
  });

  it("keeps an existing .env in the current directory", () => {
    const cwd = createTemporaryDirectory();
    const originalEnvironment = "JWT_SECRET=keep-this-secret\nCUSTOM_VALUE=preserved\n";
    writeFileSync(path.join(cwd, ".env"), originalEnvironment);

    const result = createProject(
      {
        name: "incurrent",
        directory: cwd,
        install: false,
        git: false,
        dryRun: false,
      },
      { cwd, log: () => undefined },
    );

    expect(result.applied).toBe(true);
    expect(readFileSync(path.join(cwd, ".env"), "utf8")).toBe(originalEnvironment);
  });

  it("runs install and git steps through the injected runners", () => {
    const cwd = createTemporaryDirectory();
    const commands: string[][] = [];
    let gitDirectory: string | undefined;

    createProject(
      { name: "withopts", install: true, git: true, dryRun: false },
      {
        cwd,
        log: () => undefined,
        runCommand: (args) => {
          commands.push(args);
        },
        runGit: (directory) => {
          gitDirectory = directory;
        },
      },
    );

    expect(commands).toEqual([
      ["install", "--no-audit", "--no-fund"],
      ["run", "build:packages"],
    ]);
    expect(gitDirectory).toBe(path.join(cwd, "withopts"));
  });

  it("rolls back the target directory when a step fails", () => {
    const cwd = createTemporaryDirectory();
    const logs: string[] = [];

    expect(() =>
      createProject(
        { name: "boom", install: true, git: false, dryRun: false },
        {
          cwd,
          log: (text) => logs.push(text),
          runCommand: () => {
            throw new Error("install failed");
          },
        },
      ),
    ).toThrow("install failed");

    expect(existsSync(path.join(cwd, "boom"))).toBe(false);
    expect(logs.join("\n")).toContain("Creation failed. Rolled back changes.");
  });

  it("rejects invalid names and occupied directories", () => {
    const cwd = createTemporaryDirectory();

    expect(() =>
      createProject(
        { name: "Bad Name", install: false, git: false, dryRun: false },
        { cwd, log: () => undefined },
      ),
    ).toThrow("must start with a letter");

    const occupied = path.join(cwd, "occupied");
    mkdirSync(occupied);
    writeFileSync(path.join(occupied, "keep.txt"), "data");

    expect(() =>
      createProject(
        { name: "occupied", install: false, git: false, dryRun: false },
        { cwd, log: () => undefined },
      ),
    ).toThrow("already exists and is not empty");
  });

  it("honours the --dir option for the target location", () => {
    const cwd = createTemporaryDirectory();

    const result = createProject(
      { name: "renamed", directory: "nested/target", install: false, git: false, dryRun: false },
      { cwd, log: () => undefined },
    );

    expect(result.targetDirectory).toBe(path.join(cwd, "nested", "target"));
    expect(existsSync(path.join(cwd, "nested", "target", "package.json"))).toBe(true);
    expect(existsSync(path.join(cwd, "renamed"))).toBe(false);
  });
});

describe("create command", () => {
  it("creates a project non-interactively with --yes", async () => {
    const cwd = createTemporaryDirectory();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["create", "cli-made", "--yes", "--no-install", "--no-git"],
      cwd,
      io: capture.io,
      isTTY: false,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain('Created project "cli-made"');
    expect(existsSync(path.join(cwd, "cli-made", "apps/api-gateway/src/app.ts"))).toBe(true);
  });

  it("creates in the current directory when the name is .", async () => {
    const cwd = path.join(createTemporaryDirectory(), "my-app-2");
    mkdirSync(cwd, { recursive: true });
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["create", ".", "--yes", "--no-install", "--no-git"],
      cwd,
      io: capture.io,
      isTTY: false,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain('Created project "my-app-2"');
    expect(stdoutText(capture)).not.toContain("cd .");
    expect(existsSync(path.join(cwd, "package.json"))).toBe(true);
  });

  it("normalizes the current directory name when it has spaces", async () => {
    const cwd = path.join(createTemporaryDirectory(), "My App 2");
    mkdirSync(cwd, { recursive: true });
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["create", ".", "--yes", "--no-install", "--no-git"],
      cwd,
      io: capture.io,
      isTTY: false,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain('Created project "my-app-2"');
    expect(existsSync(path.join(cwd, "package.json"))).toBe(true);
  });

  it("prints a dry-run plan without creating the directory", async () => {
    const cwd = createTemporaryDirectory();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["create", "dry-made", "--yes", "--dry-run"],
      cwd,
      io: capture.io,
      isTTY: false,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("Dry run: would create");
    expect(existsSync(path.join(cwd, "dry-made"))).toBe(false);
  });

  it("requires a name when not interactive", async () => {
    const cwd = createTemporaryDirectory();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["create", "--yes"],
      cwd,
      io: capture.io,
      isTTY: false,
    });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("Project name is required");
  });

  it("rejects invalid project names", async () => {
    const cwd = createTemporaryDirectory();
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["create", "Bad_Name", "--yes"],
      cwd,
      io: capture.io,
      isTTY: false,
    });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("lowercase letters, numbers, and hyphens");
  });
});

describe("create wizard", () => {
  it("uses defaults when answers are empty", async () => {
    const answers = ["", "", ""];
    let index = 0;

    const result = await runWizard(async () => answers[index++] ?? "", {
      defaultName: "my-microservices",
    });

    expect(result).toEqual({
      projectName: "my-microservices",
      install: true,
      git: false,
    });
  });

  it("shows the normalized current directory as the project name default", async () => {
    const prompts: string[] = [];
    const answers = ["", "", ""];

    const result = await runWizard(
      async (question) => {
        prompts.push(question);
        return answers.shift() ?? "";
      },
      { defaultName: "my-app-2" },
    );

    expect(prompts[0]).toBe("Project name [my-app-2]: ");
    expect(result.projectName).toBe("my-app-2");
  });

  it("re-prompts on invalid names and parses yes/no answers", async () => {
    const answers = ["Bad_Name", "cool-app", "n", "y"];
    let index = 0;

    const result = await runWizard(async () => answers[index++] ?? "", {
      defaultName: "my-microservices",
    });

    expect(result).toEqual({ projectName: "cool-app", install: false, git: true });
  });
});
