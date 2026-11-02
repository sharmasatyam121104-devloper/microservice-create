#!/usr/bin/env node
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(scriptsDirectory, "..");
const registryPath = path.join(workspaceRoot, "service-registry.json");
const statePath = path.join(workspaceRoot, ".dev-pids.json");
const require = createRequire(import.meta.url);
const colors = ["blue", "green", "yellow", "magenta", "cyan", "red", "white", "gray"];

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

function shortName(service) {
  if (service.type === "gateway") {
    return "gateway";
  }

  return service.name.endsWith("-service")
    ? service.name.slice(0, -"-service".length)
    : service.name;
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readState() {
  if (!existsSync(statePath)) {
    return null;
  }

  try {
    return JSON.parse(readFileSync(statePath, "utf8"));
  } catch {
    return null;
  }
}

function clearState() {
  try {
    rmSync(statePath, { force: true });
  } catch {
    // Best effort cleanup.
  }
}

function ensureNoRunningStack() {
  const state = readState();

  if (!state) {
    return;
  }

  if (isProcessAlive(state.runnerPid) || isProcessAlive(state.concurrentlyPid)) {
    fail(
      "A development stack is already tracked for this project. " +
        "Run `npm run stop:all` before starting another one.",
    );
  }

  clearState();
}

function loadRegistry() {
  let registry;

  try {
    registry = JSON.parse(readFileSync(registryPath, "utf8"));
  } catch (error) {
    fail(`Could not read service-registry.json: ${error instanceof Error ? error.message : error}`);
  }

  if (!Array.isArray(registry.services) || registry.services.length === 0) {
    fail("service-registry.json does not contain any services.");
  }

  return registry;
}

function buildEntries(registry) {
  const gateway = registry.services.find((service) => service.type === "gateway");
  const services = registry.services
    .filter((service) => service.type === "service")
    .sort((left, right) => left.port - right.port);
  const ordered = gateway ? [gateway, ...services] : services;

  return ordered.map((service, index) => ({
    name: shortName(service),
    packageName: service.packageName,
    port: service.port,
    command: `npm run dev --workspace ${service.packageName}`,
    color: colors[index % colors.length],
  }));
}

function checkPort(port) {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once("error", (error) => {
      resolve(error.code === "EADDRINUSE" ? "in-use" : error.message);
    });
    server.once("listening", () => {
      server.close(() => resolve(null));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function checkPortConflicts(entries) {
  const conflicts = [];

  for (const entry of entries) {
    const result = await checkPort(entry.port);

    if (result) {
      conflicts.push({ ...entry, reason: result });
    }
  }

  if (conflicts.length === 0) {
    return;
  }

  console.error("\nCannot start the development stack because these ports are unavailable:");

  for (const conflict of conflicts) {
    const detail = conflict.reason === "in-use" ? "already in use" : conflict.reason;
    console.error(`  ${conflict.name} (port ${conflict.port}): ${detail}`);
  }

  console.error("\nStop the conflicting process or run `npm run stop:all` for this project.");
  process.exit(1);
}

function localServiceEnvironment(registry) {
  const environment = {};

  for (const service of registry.services) {
    if (service.type === "service" && service.envKey) {
      environment[service.envKey] = `http://127.0.0.1:${service.port}`;
    }
  }

  return environment;
}

function killTree(pid) {
  if (!isProcessAlive(pid)) {
    return;
  }

  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }

  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Process already exited.
  }
}

function main() {
  ensureNoRunningStack();

  const registry = loadRegistry();
  const entries = buildEntries(registry);
  const state = {
    runnerPid: process.pid,
    concurrentlyPid: null,
    startedAt: new Date().toISOString(),
    workspaceRoot,
    services: entries.map((entry) => ({
      name: entry.name,
      packageName: entry.packageName,
      port: entry.port,
    })),
  };

  checkPortConflicts(entries).then(() => {
    console.log("Building shared packages...");
    const build = spawnSync("npm", ["run", "build:packages"], {
      cwd: workspaceRoot,
      stdio: "inherit",
      shell: process.platform === "win32",
    });

    if (build.error) {
      fail(`Could not build shared packages: ${build.error.message}`);
    }

    if (build.status !== 0) {
      fail("Shared package build failed.");
    }

    const concurrentlyCli = path.join(
      path.dirname(require.resolve("concurrently/package.json")),
      "dist",
      "bin",
      "index.js",
    );
    const concurrentlyArguments = [
      concurrentlyCli,
      "--kill-others-on-fail",
      "--names",
      entries.map((entry) => entry.name).join(","),
      "--prefix-colors",
      entries.map((entry) => entry.color).join(","),
      ...entries.map((entry) => entry.command),
    ];

    console.log("\nStarting:");
    for (const entry of entries) {
      console.log(`  ${entry.name} (port ${entry.port})`);
    }
    console.log("");

    const child = spawn(process.execPath, concurrentlyArguments, {
      cwd: workspaceRoot,
      env: {
        ...process.env,
        ...localServiceEnvironment(registry),
        FORCE_COLOR: "1",
      },
      stdio: "inherit",
      windowsHide: false,
    });

    state.concurrentlyPid = child.pid ?? null;
    writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");

    let shuttingDown = false;
    let forceTimer;

    const finish = (exitCode) => {
      if (forceTimer) {
        clearTimeout(forceTimer);
      }

      clearState();

      if (shuttingDown) {
        console.log("\nDevelopment stack stopped.");
      } else if (exitCode !== 0) {
        console.log(
          `\nThe development stack stopped because a service failed (exit code ${exitCode}).`,
        );
      } else {
        console.log("\nDevelopment stack stopped.");
      }

      process.exit(exitCode);
    };

    const shutdown = (signal) => {
      if (shuttingDown) {
        return;
      }

      shuttingDown = true;
      console.log(`\nReceived ${signal}. Stopping services...`);

      if (child.exitCode === null && child.signalCode === null && process.platform !== "win32") {
        try {
          child.kill(signal);
        } catch {
          // The process may already be gone.
        }
      }

      forceTimer = setTimeout(() => {
        if (child.pid) {
          killTree(child.pid);
        }

        finish(1);
      }, 8000);
    };

    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));

    child.once("error", (error) => {
      console.error(`\nCould not start the development stack: ${error.message}`);
      clearState();
      process.exit(1);
    });

    child.once("close", (code) => {
      finish(code ?? 1);
    });
  });
}

main();
