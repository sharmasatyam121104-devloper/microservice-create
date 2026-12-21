import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Command } from "../src/command.js";
import { run } from "../src/run.js";
import {
  findPluginsFile,
  loadPlugins,
  PluginError,
  PluginRegistry,
  readPluginEntries,
  type CliPlugin,
} from "../src/lib/plugins/index.js";
import { createCapturedIo, stderrText, stdoutText } from "./helpers.js";

function makeCommand(name: string, runImpl?: Command["run"]): Command {
  return {
    name,
    summary: `${name} summary`,
    usage: name,
    positionals: [],
    options: [],
    run: runImpl ?? (() => 0),
  };
}

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "msc-plugins-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("PluginRegistry", () => {
  it("registers plugin commands and looks them up", () => {
    const registry = new PluginRegistry();
    const command = makeCommand("deploy");
    registry.register({ name: "deploy-plugin", commands: [command] });

    expect(registry.size).toBe(1);
    expect(registry.getCommands()).toEqual([command]);
    expect(registry.findCommand("deploy")).toEqual({
      command,
      pluginName: "deploy-plugin",
    });
    expect(registry.findCommand("nope")).toBeUndefined();
  });

  it("rejects an empty plugin name", () => {
    const registry = new PluginRegistry();
    expect(() => registry.register({ name: "  " })).toThrow(PluginError);
  });

  it("rejects duplicate plugin names", () => {
    const registry = new PluginRegistry();
    registry.register({ name: "dup" });

    expect(() => registry.register({ name: "dup" })).toThrow(
      'plugin "dup": a plugin with this name is already registered.',
    );
  });

  it("rejects shadowing a built-in command", () => {
    const registry = new PluginRegistry();

    expect(() =>
      registry.register(
        { name: "evil", commands: [makeCommand("list")] },
        { builtinCommands: [makeCommand("list")] },
      ),
    ).toThrow('command "list" conflicts with a built-in command.');
  });

  it("rejects shadowing another plugin's command", () => {
    const registry = new PluginRegistry();
    registry.register({ name: "first", commands: [makeCommand("shared")] });

    expect(() => registry.register({ name: "second", commands: [makeCommand("shared")] })).toThrow(
      'command "shared" conflicts with a command from plugin "first".',
    );
  });

  it("rejects commands without a name", () => {
    const registry = new PluginRegistry();
    expect(() => registry.register({ name: "broken", commands: [makeCommand("")] })).toThrow(
      "every command must have a non-empty name.",
    );
  });

  it("runs before and after hooks for the owning plugin", async () => {
    const registry = new PluginRegistry();
    const events: string[] = [];

    registry.register({
      name: "observer",
      commands: [
        makeCommand("watch", () => {
          events.push("run");
          return 3;
        }),
      ],
      hooks: {
        beforeCommand: () => {
          events.push("before");
        },
        afterCommand: ({ exitCode }) => {
          events.push(`after:${String(exitCode)}`);
        },
      },
    });

    const command = registry.findCommand("watch")!.command;
    const invocation = { options: {}, positionals: [] };
    const context = {
      cwd: ".",
      env: {},
      io: { out: () => undefined, err: () => undefined },
      isTTY: false,
    };

    await registry.runBeforeCommand(command, { invocation, context });
    const exitCode = await command.run(invocation, context);
    await registry.runAfterCommand(command, { invocation, context, exitCode });

    expect(events).toEqual(["before", "run", "after:3"]);
  });

  it("skips hooks for built-in commands", async () => {
    const registry = new PluginRegistry();
    let called = false;

    registry.register({
      name: "observer",
      hooks: {
        beforeCommand: () => {
          called = true;
        },
      },
    });

    await registry.runBeforeCommand(makeCommand("list"), {
      invocation: { options: {}, positionals: [] },
      context: {
        cwd: ".",
        env: {},
        io: { out: () => undefined, err: () => undefined },
        isTTY: false,
      },
    });

    expect(called).toBe(false);
  });

  it("routes onError to the owning plugin only", async () => {
    const registry = new PluginRegistry();
    const seen: string[] = [];

    registry.register({
      name: "owner",
      commands: [makeCommand("own-cmd")],
      hooks: {
        onError: ({ pluginName }) => {
          seen.push(pluginName);
        },
      },
    });
    registry.register({
      name: "global",
      hooks: {
        onError: ({ pluginName }) => {
          seen.push(pluginName);
        },
      },
    });

    const owned = registry.findCommand("own-cmd")!.command;
    await registry.runErrorHooks({ command: owned, error: new Error("boom") });
    expect(seen).toEqual(["owner", "global"]);

    seen.length = 0;
    await registry.runErrorHooks({ command: makeCommand("builtin"), error: new Error("x") });
    expect(seen).toEqual(["global"]);
  });
});

describe("plugin file loading", () => {
  it("finds no plugins file when none exists", async () => {
    const dir = await makeTempDir();
    const result = await loadPlugins(dir);

    expect(result.plugins).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(findPluginsFile(dir)).toBeUndefined();
  });

  it("walks up to a parent directory containing the file", async () => {
    const root = await makeTempDir();
    const child = path.join(root, "packages", "app");
    await writeFile(path.join(root, "microservice.plugins.json"), '{"plugins":[]}');

    expect(findPluginsFile(child)).toBe(path.join(root, "microservice.plugins.json"));
  });

  it("loads a local plugin module declared in the file", async () => {
    const root = await makeTempDir();

    await writeFile(
      path.join(root, "my-plugin.mjs"),
      `
      export default {
        name: "file-plugin",
        commands: [
          {
            name: "hello-from-file",
            summary: "says hello",
            usage: "hello-from-file",
            positionals: [],
            options: [],
            run: () => 42,
          },
        ],
      };
      `,
    );

    await writeFile(
      path.join(root, "microservice.plugins.json"),
      JSON.stringify({ plugins: ["./my-plugin.mjs"] }),
    );

    const result = await loadPlugins(root);

    expect(result.errors).toEqual([]);
    expect(result.plugins).toHaveLength(1);
    expect(result.plugins[0]?.name).toBe("file-plugin");
    expect(result.plugins[0]?.commands?.[0]?.name).toBe("hello-from-file");
  });

  it("skips disabled entries", async () => {
    const root = await makeTempDir();

    await writeFile(path.join(root, "p.mjs"), `export default { name: "disabled-plugin" };`);
    await writeFile(
      path.join(root, "microservice.plugins.json"),
      JSON.stringify({ plugins: [{ module: "./p.mjs", enabled: false }] }),
    );

    const result = await loadPlugins(root);
    expect(result.plugins).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it("collects an error for malformed JSON without throwing", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "microservice.plugins.json"), "{ not json");

    const result = await loadPlugins(root);
    expect(result.plugins).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("invalid JSON");
  });

  it("collects an error for invalid entry shapes", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "microservice.plugins.json"),
      JSON.stringify({ plugins: [{ nope: true }, 42] }),
    );

    const result = await loadPlugins(root);
    expect(result.plugins).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("index 0");
  });

  it("collects an error when a module fails to import", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "microservice.plugins.json"),
      JSON.stringify({ plugins: ["./missing-plugin.mjs"] }),
    );

    const result = await loadPlugins(root);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("failed to load");
  });

  it("collects an error when a module exports no plugin", async () => {
    const root = await makeTempDir();
    await writeFile(path.join(root, "empty.mjs"), `export const notAPlugin = 1;`);
    await writeFile(
      path.join(root, "microservice.plugins.json"),
      JSON.stringify({ plugins: ["./empty.mjs"] }),
    );

    const result = await loadPlugins(root);
    expect(result.plugins).toEqual([]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("does not export a plugin");
  });

  it("parses string and object entries", async () => {
    const root = await makeTempDir();
    const file = path.join(root, "microservice.plugins.json");
    await writeFile(
      file,
      JSON.stringify({ plugins: ["./a.mjs", { module: "./b.mjs", enabled: true }] }),
    );

    const { entries, error } = readPluginEntries(file);
    expect(error).toBeUndefined();
    expect(entries).toEqual([{ module: "./a.mjs" }, { module: "./b.mjs", enabled: true }]);
  });
});

describe("run with plugins", () => {
  it("runs a programmatic plugin command", async () => {
    const capture = createCapturedIo();

    const plugin: CliPlugin = {
      name: "test-plugin",
      commands: [
        {
          ...makeCommand("plugin-cmd", ({ positionals }) => {
            capture.io.out(`ran:${positionals.join(",")}`);
            return 7;
          }),
          positionals: [
            { name: "args", description: "arguments", required: false, variadic: true },
          ],
        },
      ],
    };

    const exitCode = await run({
      argv: ["plugin-cmd", "a", "b"],
      plugins: [plugin],
      io: capture.io,
    });

    expect(exitCode).toBe(7);
    expect(stdoutText(capture)).toBe("ran:a,b");
  });

  it("lists plugin commands in root help", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["--help"],
      plugins: [{ name: "p", commands: [makeCommand("deploy")] }],
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("deploy");
    expect(stdoutText(capture)).toContain("deploy summary");
  });

  it("prints help for a plugin command", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["help", "deploy"],
      plugins: [
        {
          name: "p",
          commands: [
            {
              ...makeCommand("deploy"),
              description: "Deploys the stack.",
            },
          ],
        },
      ],
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stdoutText(capture)).toContain("microservice-create deploy");
    expect(stdoutText(capture)).toContain("Deploys the stack.");
  });

  it("reports unknown plugin commands like any other unknown command", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["not-a-command"],
      plugins: [{ name: "p", commands: [makeCommand("deploy")] }],
      io: capture.io,
    });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain('Unknown command "not-a-command"');
  });

  it("warns and keeps built-ins when a plugin conflicts with one", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "package.json"),
      `${JSON.stringify(
        {
          name: "fixture-project",
          private: true,
          type: "module",
          workspaces: ["apps/*", "packages/*"],
          scripts: {},
        },
        null,
        2,
      )}\n`,
    );
    await writeFile(
      path.join(root, "service-registry.json"),
      `${JSON.stringify(
        {
          version: 1,
          portRange: { start: 3000, assignmentStart: 4004, end: 4010 },
          services: [
            {
              name: "api-gateway",
              type: "gateway",
              packageName: "@microservice-create/api-gateway",
              directory: "apps/api-gateway",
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
    const capture = createCapturedIo();

    const exitCode = await run({
      argv: ["list"],
      cwd: root,
      plugins: [{ name: "greedy", commands: [makeCommand("list")] }],
      io: capture.io,
    });

    expect(stderrText(capture)).toContain("plugin warning");
    expect(stderrText(capture)).toContain("conflicts with a built-in command");
    // The built-in list command still ran successfully.
    expect(exitCode).toBe(0);
  });

  it("runs before, command, and after hooks in order", async () => {
    const capture = createCapturedIo();
    const events: string[] = [];

    const plugin: CliPlugin = {
      name: "hooked",
      commands: [
        makeCommand("traced", () => {
          events.push("command");
          return 0;
        }),
      ],
      hooks: {
        beforeCommand: ({ command }) => {
          events.push(`before:${command.name}`);
        },
        afterCommand: ({ exitCode }) => {
          events.push(`after:${String(exitCode)}`);
        },
      },
    };

    const exitCode = await run({
      argv: ["traced"],
      plugins: [plugin],
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(events).toEqual(["before:traced", "command", "after:0"]);
  });

  it("runs onError when a plugin command throws", async () => {
    const capture = createCapturedIo();
    const seen: unknown[] = [];

    const plugin: CliPlugin = {
      name: "failing",
      commands: [
        makeCommand("boom", () => {
          throw new Error("kaput");
        }),
      ],
      hooks: {
        onError: ({ error }) => {
          seen.push(error);
        },
      },
    };

    const exitCode = await run({ argv: ["boom"], plugins: [plugin], io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain("error: kaput");
    expect(seen).toHaveLength(1);
    expect((seen[0] as Error).message).toBe("kaput");
  });

  it("still reports plugin load failures as warnings and runs built-ins", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "microservice.plugins.json"),
      JSON.stringify({ plugins: ["./missing.mjs"] }),
    );

    const capture = createCapturedIo();
    const exitCode = await run({
      argv: ["--version"],
      cwd: root,
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stderrText(capture)).toContain("plugin warning");
    expect(stderrText(capture)).toContain("failed to load");
    expect(stdoutText(capture)).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("does not load files when plugins are provided programmatically", async () => {
    const root = await makeTempDir();
    await writeFile(
      path.join(root, "microservice.plugins.json"),
      JSON.stringify({ plugins: ["./missing.mjs"] }),
    );

    const capture = createCapturedIo();
    const exitCode = await run({
      argv: ["--version"],
      cwd: root,
      plugins: [],
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stderrText(capture)).toBe("");
  });

  it("loads file plugins when explicitly requested alongside programmatic ones", async () => {
    const root = await makeTempDir();

    await writeFile(
      path.join(root, "extra.mjs"),
      `export default { name: "extra", commands: [] };`,
    );
    await writeFile(
      path.join(root, "microservice.plugins.json"),
      JSON.stringify({ plugins: ["./extra.mjs"] }),
    );

    const capture = createCapturedIo();
    const exitCode = await run({
      argv: ["--version"],
      cwd: root,
      plugins: [{ name: "inline" }],
      loadPlugins: true,
      io: capture.io,
    });

    expect(exitCode).toBe(0);
    expect(stderrText(capture)).toBe("");
  });
});
