import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  checkPort,
  collectStatus,
  isProcessAlive,
  readDevState,
  resolveSelectedServices,
  stateFilePath,
  type ServiceRegistryLike,
} from "../src/lib/process/manager.js";

const temporaryDirectories: string[] = [];

function createTemporaryWorkspace(): string {
  const directory = mkdtempSync(path.join(os.tmpdir(), "msc-process-"));
  temporaryDirectories.push(directory);

  const registry: ServiceRegistryLike = {
    version: 1,
    portRange: { start: 45000, assignmentStart: 45006, end: 45010 },
    services: [
      {
        name: "api-gateway",
        type: "gateway",
        packageName: "@microservice-scapfold/api-gateway",
        directory: "apps/api-gateway",
        port: 45000,
        internalUrl: "http://api-gateway:45000",
        public: true,
        hasDatabase: false,
      },
      {
        name: "auth-service",
        type: "service",
        packageName: "@microservice-scapfold/auth-service",
        directory: "apps/services/auth-service",
        port: 45001,
        internalUrl: "http://auth-service:45001",
        routePrefix: "/api/v1/auth",
        envKey: "AUTH_SERVICE_URL",
        slug: "auth",
        hasDatabase: false,
        exposeInDev: true,
      },
      {
        name: "user-service",
        type: "service",
        packageName: "@microservice-scapfold/user-service",
        directory: "apps/services/user-service",
        port: 45002,
        internalUrl: "http://user-service:45002",
        routePrefix: "/api/v1/users",
        envKey: "USER_SERVICE_URL",
        slug: "users",
        hasDatabase: true,
        databaseName: "microservice_scapfold_user",
        exposeInDev: true,
      },
    ],
  };

  writeFileSync(path.join(directory, "service-registry.json"), JSON.stringify(registry, null, 2));
  mkdirSync(path.join(directory, "apps"), { recursive: true });

  return directory;
}

afterEach(async () => {
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop();
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("isProcessAlive", () => {
  it("returns true for the current process", () => {
    expect(isProcessAlive(process.pid)).toBe(true);
  });

  it("returns false for invalid pids", () => {
    expect(isProcessAlive(0)).toBe(false);
    expect(isProcessAlive(-1)).toBe(false);
    expect(isProcessAlive(null)).toBe(false);
    expect(isProcessAlive(undefined)).toBe(false);
    expect(isProcessAlive(Number.NaN)).toBe(false);
  });

  it("returns false for a pid that does not exist", () => {
    expect(isProcessAlive(999_999_999)).toBe(false);
  });
});

describe("checkPort", () => {
  it("reports false for a free port", async () => {
    await expect(checkPort(0)).resolves.toBe(false);
  });

  it("reports true when a listener is bound", async () => {
    const server: Server = createServer();
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;

    try {
      await expect(checkPort(port)).resolves.toBe(true);
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  });
});

describe("readDevState", () => {
  it("returns null when the state file is missing", () => {
    const root = createTemporaryWorkspace();
    expect(readDevState(root)).toBeNull();
  });

  it("reads a valid state file", () => {
    const root = createTemporaryWorkspace();
    writeFileSync(
      stateFilePath(root),
      JSON.stringify({
        runnerPid: process.pid,
        startedAt: "2026-01-01T00:00:00.000Z",
        workspaceRoot: root,
        services: [],
      }),
    );

    const state = readDevState(root);
    expect(state?.runnerPid).toBe(process.pid);
    expect(state?.startedAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("ignores a state file that belongs to another workspace", () => {
    const root = createTemporaryWorkspace();
    writeFileSync(
      stateFilePath(root),
      JSON.stringify({ runnerPid: 123, workspaceRoot: "C:/somewhere/else" }),
    );

    expect(readDevState(root)).toBeNull();
  });

  it("returns null for a corrupt state file", () => {
    const root = createTemporaryWorkspace();
    writeFileSync(stateFilePath(root), "{not json");

    expect(readDevState(root)).toBeNull();
  });
});

describe("resolveSelectedServices", () => {
  const registry = {
    services: [
      {
        name: "api-gateway",
        type: "gateway",
        packageName: "@microservice-scapfold/api-gateway",
        port: 4000,
      },
      {
        name: "auth-service",
        type: "service",
        packageName: "@microservice-scapfold/auth-service",
        port: 4001,
      },
      {
        name: "user-service",
        type: "service",
        packageName: "@microservice-scapfold/user-service",
        port: 4002,
      },
    ],
  } as unknown as ServiceRegistryLike;

  it("matches short names, full names, and is case-insensitive", () => {
    expect(resolveSelectedServices(registry, ["auth"])).toEqual([
      { name: "auth-service", packageName: "@microservice-scapfold/auth-service", port: 4001 },
    ]);

    expect(resolveSelectedServices(registry, ["USER-SERVICE"])).toEqual([
      { name: "user-service", packageName: "@microservice-scapfold/user-service", port: 4002 },
    ]);

    expect(resolveSelectedServices(registry, ["gateway"])).toEqual([
      { name: "api-gateway", packageName: "@microservice-scapfold/api-gateway", port: 4000 },
    ]);
  });

  it("sorts selections by port", () => {
    const selected = resolveSelectedServices(registry, ["user", "gateway"]);
    expect(selected.map((entry) => entry.port)).toEqual([4000, 4002]);
  });

  it("throws for unknown services with a helpful message", () => {
    expect(() => resolveSelectedServices(registry, ["billing"])).toThrow(
      'Unknown service(s): billing. Run "microservice-create list"',
    );
  });
});

describe("collectStatus", () => {
  it("reports stopped services when no listeners exist", async () => {
    const root = createTemporaryWorkspace();
    const status = await collectStatus(root);

    expect(status.stateFilePresent).toBe(false);
    expect(status.runnerAlive).toBe(false);
    expect(status.rows).toHaveLength(3);
    expect(status.rows.every((row) => !row.running)).toBe(true);
  });

  it("reports a listening service as running", async () => {
    const root = createTemporaryWorkspace();
    const server = createServer();

    // Bind to the auth-service port from the temporary registry.
    await new Promise<void>((resolve) => {
      server.listen(45001, "127.0.0.1", resolve);
    });

    try {
      const status = await collectStatus(root);
      const authRow = status.rows.find((row) => row.name === "auth-service");
      expect(authRow?.running).toBe(true);

      const gatewayRow = status.rows.find((row) => row.name === "api-gateway");
      expect(gatewayRow?.running).toBe(false);
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
      });
    }
  });

  it("reports the runner as alive when its pid matches", async () => {
    const root = createTemporaryWorkspace();
    writeFileSync(
      stateFilePath(root),
      JSON.stringify({ runnerPid: process.pid, workspaceRoot: root }),
    );

    const status = await collectStatus(root);

    expect(status.stateFilePresent).toBe(true);
    expect(status.runnerAlive).toBe(true);
    expect(status.runnerPid).toBe(process.pid);
  });
});
