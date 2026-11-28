import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  serviceRegistryFileName,
  serviceRegistrySchema,
  type ServiceRegistry,
} from "@microservice-scapfold/config";

/** Loads and validates the registry directly from a known workspace root. */
function loadRegistryFromRoot(root: string): ServiceRegistry {
  const registryPath = path.join(root, serviceRegistryFileName);

  if (!existsSync(registryPath)) {
    throw new Error(`Service registry was not found at "${registryPath}".`);
  }

  let source: unknown;

  try {
    source = JSON.parse(readFileSync(registryPath, "utf8")) as unknown;
  } catch (error) {
    throw new Error(
      `Could not parse service registry at "${registryPath}": ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  }

  const result = serviceRegistrySchema.safeParse(source);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => {
        const location = issue.path.length > 0 ? issue.path.join(".") : "registry";
        return `${location}: ${issue.message}`;
      })
      .join("; ");

    throw new Error(`Invalid service registry at "${registryPath}". ${problems}`);
  }

  return result.data;
}

export interface DevServiceEntry {
  readonly name: string;
  readonly packageName: string;
  readonly port: number;
}

/** Loose registry shape accepted by helpers that only need names and ports. */
export interface ServiceRegistryLike {
  readonly version?: number;
  readonly portRange?: { start: number; assignmentStart: number; end: number };
  readonly services: ReadonlyArray<{
    readonly name: string;
    readonly type?: string;
    readonly packageName: string;
    readonly directory?: string;
    readonly port: number;
    readonly internalUrl?: string;
    readonly routePrefix?: string;
    readonly envKey?: string;
    readonly slug?: string;
    readonly hasDatabase?: boolean;
    readonly databaseName?: string;
    readonly exposeInDev?: boolean;
    readonly public?: boolean;
  }>;
}

export interface DevState {
  readonly runnerPid?: number | null;
  readonly concurrentlyPid?: number | null;
  readonly startedAt?: string;
  readonly workspaceRoot?: string;
  readonly services?: DevServiceEntry[];
}

export interface ServiceStatusRow {
  readonly name: string;
  readonly port: number;
  /** True when something is listening on the service port. */
  readonly running: boolean;
}

export interface StackStatus {
  readonly stateFilePresent: boolean;
  readonly runnerPid?: number;
  readonly runnerAlive: boolean;
  readonly startedAt?: string;
  readonly rows: ServiceStatusRow[];
}

export function stateFilePath(root: string): string {
  return path.join(root, ".dev-pids.json");
}

export function readDevState(root: string): DevState | null {
  const filePath = stateFilePath(root);

  if (!existsSync(filePath)) {
    return null;
  }

  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as DevState;

    if (parsed.workspaceRoot !== undefined && path.resolve(parsed.workspaceRoot) !== root) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function isProcessAlive(pid: number | null | undefined): boolean {
  if (pid === null || pid === undefined || !Number.isInteger(pid) || pid <= 0) {
    return false;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Returns true when something is already listening on the port. */
export function checkPort(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once("error", (error: NodeJS.ErrnoException) => {
      resolve(error.code === "EADDRINUSE");
    });

    server.once("listening", () => {
      server.close(() => {
        resolve(false);
      });
    });

    server.listen(port, host);
  });
}

export async function collectStatus(root: string): Promise<StackStatus> {
  const registry = loadRegistryFromRoot(root);
  const state = readDevState(root);
  const trackedPids = new Set<number>();

  for (const pid of [state?.runnerPid, state?.concurrentlyPid]) {
    if (typeof pid === "number") {
      trackedPids.add(pid);
    }
  }

  const rows: ServiceStatusRow[] = [];

  for (const service of registry.services) {
    const running = await checkPort(service.port);
    rows.push({ name: service.name, port: service.port, running });
  }

  return {
    stateFilePresent: state !== null,
    ...(state?.runnerPid !== undefined && typeof state.runnerPid === "number"
      ? { runnerPid: state.runnerPid }
      : {}),
    runnerAlive: isAnyAlive(trackedPids),
    ...(state?.startedAt !== undefined ? { startedAt: state.startedAt } : {}),
    rows,
  };
}

function isAnyAlive(pids: ReadonlySet<number>): boolean {
  for (const pid of pids) {
    if (isProcessAlive(pid)) {
      return true;
    }
  }

  return false;
}

export interface StartStackResult {
  readonly child: ChildProcess;
}

/**
 * Starts the full development stack in the foreground by delegating to the
 * existing `dev:all` root script so ports, builds, and state tracking stay
 * in one place.
 */
export function startStack(root: string, env: NodeJS.ProcessEnv = process.env): StartStackResult {
  const child = spawn("npm", ["run", "dev:all"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...env },
  });

  return { child };
}

export interface StartServicesOptions {
  readonly root: string;
  readonly serviceNames: readonly string[];
  readonly env?: NodeJS.ProcessEnv;
  readonly onOutput?: (name: string, text: string) => void;
  readonly onExit?: (name: string, code: number | null) => void;
}

export interface StartedService {
  readonly name: string;
  readonly packageName: string;
  readonly port: number;
  readonly child: ChildProcess;
}

/** Short display name: strips the "-service" suffix and the "api-" prefix. */
function shortServiceName(name: string): string {
  let short = name;

  if (short.endsWith("-service")) {
    short = short.slice(0, -"-service".length);
  }

  if (short.startsWith("api-")) {
    short = short.slice("api-".length);
  }

  return short;
}

/** Resolves registry entries for the requested short or full service names. */
export function resolveSelectedServices(
  registry: ServiceRegistryLike,
  selected: readonly string[],
): DevServiceEntry[] {
  const matches = registry.services
    .filter((service) => {
      const short = shortServiceName(service.name);
      return selected.some((name) => {
        const wanted = name.trim().toLowerCase();
        return wanted === service.name.toLowerCase() || wanted === short;
      });
    })
    .map((service) => ({
      name: service.name,
      packageName: service.packageName,
      port: service.port,
    }));

  const missing = selected.filter(
    (name) =>
      !matches.some((match) => {
        const short = shortServiceName(match.name);
        return (
          match.name.toLowerCase() === name.trim().toLowerCase() ||
          short === name.trim().toLowerCase()
        );
      }),
  );

  if (missing.length > 0) {
    throw new Error(
      `Unknown service(s): ${missing.join(", ")}. Run "microservice-create list" to see registered services.`,
    );
  }

  return matches.sort((left, right) => left.port - right.port);
}

/**
 * Starts a subset of registered services with prefixed output lines. Used by
 * `microservice-create dev <service...>` for focused local development.
 */
export function startServices(options: StartServicesOptions): StartedService[] {
  const registry = loadRegistryFromRoot(options.root);
  const selected = resolveSelectedServices(registry, options.serviceNames);

  return selected.map((entry) => {
    const child = spawn("npm", ["run", "dev", "--workspace", entry.packageName], {
      cwd: options.root,
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
      env: { ...process.env, ...(options.env ?? {}) },
    });

    const forward = (stream: NodeJS.ReadableStream | null, isError: boolean) => {
      stream?.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        const lines = text.split(/\r?\n/).filter((line) => line.length > 0);

        for (const line of lines) {
          if (options.onOutput !== undefined) {
            options.onOutput(entry.name, line);
          } else if (isError) {
            process.stderr.write(`[${entry.name}] ${line}\n`);
          } else {
            process.stdout.write(`[${entry.name}] ${line}\n`);
          }
        }
      });
    };

    forward(child.stdout, false);
    forward(child.stderr, true);

    child.once("exit", (code) => {
      options.onExit?.(entry.name, code);
    });

    return { ...entry, child };
  });
}

export interface StopServicesResult {
  readonly stopped: string[];
  readonly failed: string[];
}

/**
 * Stops foreground-started services with SIGTERM (and force-kills after a
 * grace period on POSIX; taskkill on Windows).
 */
export async function stopStartedServices(
  started: readonly StartedService[],
  graceMs = 5000,
): Promise<StopServicesResult> {
  const stopped: string[] = [];
  const failed: string[] = [];

  for (const entry of started) {
    const child = entry.child;

    if (child.exitCode !== null || child.signalCode !== null) {
      stopped.push(entry.name);
      continue;
    }

    const exited = new Promise<void>((resolve) => {
      child.once("exit", () => {
        resolve();
      });
    });

    terminate(child);

    const timedOut = await Promise.race([
      exited.then(() => false),
      new Promise<boolean>((resolve) => {
        setTimeout(() => {
          resolve(true);
        }, graceMs);
      }),
    ]);

    if (timedOut) {
      forceTerminate(child);
      await Promise.race([
        exited,
        new Promise<void>((resolve) => {
          setTimeout(resolve, 2000);
        }),
      ]);
    }

    if (child.exitCode !== null || child.signalCode !== null) {
      stopped.push(entry.name);
    } else {
      failed.push(entry.name);
    }
  }

  return { stopped, failed };
}

function terminate(child: ChildProcess): void {
  if (process.platform === "win32" && typeof child.pid === "number") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T"], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }

  try {
    child.kill("SIGTERM");
  } catch {
    // The process may already be gone.
  }
}

function forceTerminate(child: ChildProcess): void {
  if (process.platform === "win32" && typeof child.pid === "number") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    return;
  }

  try {
    child.kill("SIGKILL");
  } catch {
    // The process may already be gone.
  }
}

/** Delegates to the existing `stop:all` root script. */
export function stopStack(root: string): number {
  const result = spawnSync("npm", ["run", "stop:all"], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  if (result.error) {
    throw new Error(`stop:all failed: ${result.error.message}`);
  }

  return result.status ?? 1;
}
