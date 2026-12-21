#!/usr/bin/env node
import { existsSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(scriptsDirectory, "..");
const registryPath = path.join(workspaceRoot, "service-registry.json");
const statePath = path.join(workspaceRoot, ".dev-pids.json");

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

function commandLineFor(pid) {
  if (process.platform === "win32") {
    const script = [
      `$process = Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}"`,
      "if ($process) { $process.CommandLine }",
    ].join("; ");
    const result = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      { encoding: "utf8", windowsHide: true },
    );

    return result.stdout?.trim() ?? "";
  }

  const result = spawnSync("ps", ["-p", String(pid), "-o", "command="], {
    encoding: "utf8",
    windowsHide: true,
  });

  return result.stdout?.trim() ?? "";
}

function isTrackedProcess(pid, marker) {
  const commandLine = commandLineFor(pid);

  if (!commandLine) {
    return false;
  }

  const normalizedCommandLine = commandLine.toLowerCase().replaceAll("\\", "/");
  const normalizedMarker = marker.toLowerCase();
  const normalizedWorkspaceRoot = workspaceRoot.toLowerCase().replaceAll("\\", "/");

  if (!normalizedCommandLine.includes(normalizedMarker)) {
    return false;
  }

  return (
    normalizedMarker === "dev-all.mjs" || normalizedCommandLine.includes(normalizedWorkspaceRoot)
  );
}

function killTree(pid, force) {
  if (process.platform === "win32") {
    const args = ["/pid", String(pid), "/T"];

    if (force) {
      args.push("/F");
    }

    spawnSync("taskkill", args, { stdio: "ignore", windowsHide: true });
    return;
  }

  try {
    process.kill(pid, force ? "SIGKILL" : "SIGTERM");
  } catch {
    // Process already exited.
  }
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function stopProcess(label, pid) {
  if (!isProcessAlive(pid)) {
    return true;
  }

  console.log(`Stopping ${label} (PID ${pid})...`);
  killTree(pid, false);
  await wait(1500);

  if (isProcessAlive(pid)) {
    console.log(`${label} did not stop gracefully; forcing it to stop...`);
    killTree(pid, true);
    await wait(1000);
  }

  return !isProcessAlive(pid);
}

function checkPort(port) {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once("error", (error) => {
      resolve(error.code === "EADDRINUSE");
    });
    server.once("listening", () => {
      server.close(() => resolve(false));
    });
    server.listen(port, "127.0.0.1");
  });
}

async function reportRemainingPorts() {
  if (!existsSync(registryPath)) {
    return;
  }

  const registry = JSON.parse(readFileSync(registryPath, "utf8"));
  const inUse = [];

  for (const service of registry.services) {
    if (await checkPort(service.port)) {
      inUse.push(`${service.name} (port ${service.port})`);
    }
  }

  if (inUse.length > 0) {
    console.log("\nThese service ports are still in use, but were not stopped:");
    for (const service of inUse) {
      console.log(`  ${service}`);
    }
  }
}

async function main() {
  const state = readState();

  if (!state) {
    console.log("No project-managed development stack is currently tracked.");
    await reportRemainingPorts();
    return;
  }

  if (path.resolve(state.workspaceRoot ?? "") !== path.resolve(workspaceRoot)) {
    console.log("The tracked development stack belongs to a different project directory.");
    clearState();
    return;
  }

  const candidates = [
    { label: "development runner", pid: state.runnerPid, marker: "dev-all.mjs" },
    { label: "concurrently", pid: state.concurrentlyPid, marker: "concurrently" },
  ].filter((candidate) => isProcessAlive(candidate.pid));

  if (candidates.length === 0) {
    clearState();
    console.log("The tracked development stack is already stopped.");
    await reportRemainingPorts();
    return;
  }

  const trackedCandidates = [];

  for (const candidate of candidates) {
    if (isTrackedProcess(candidate.pid, candidate.marker)) {
      trackedCandidates.push(candidate);
    } else {
      console.log(
        `Skipping ${candidate.label} (PID ${candidate.pid}); it no longer belongs to this project.`,
      );
    }
  }

  if (trackedCandidates.length === 0) {
    console.log(
      "Could not verify any tracked development process. The state file was kept for inspection.",
    );
    process.exitCode = 1;
    return;
  }

  let stoppedAll = true;

  for (const candidate of trackedCandidates) {
    const stopped = await stopProcess(candidate.label, candidate.pid);
    stoppedAll = stopped && stoppedAll;

    if (stopped && candidate.marker === "dev-all.mjs") {
      break;
    }
  }

  if (stoppedAll) {
    clearState();
    console.log("Development stack stopped.");
  } else {
    console.log("Some development processes could not be stopped. The state file was kept.");
    process.exitCode = 1;
  }

  await reportRemainingPorts();
}

main().catch((error) => {
  console.error(`Stop failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
