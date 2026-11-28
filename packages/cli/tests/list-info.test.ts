import { loadServiceRegistry } from "@microservice-scapfold/config";
import { describe, expect, it } from "vitest";
import { run } from "../src/run.js";
import { createCapturedIo, stderrText, stdoutText } from "./helpers.js";

describe("list command", () => {
  it("prints a table of every registered service", async () => {
    const registry = loadServiceRegistry();
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["list"], io: capture.io });
    const output = stdoutText(capture);

    expect(exitCode).toBe(0);
    expect(output).toContain("NAME");
    expect(output).toContain("PORT");
    expect(output).toContain("ROUTE");

    for (const service of registry.services) {
      expect(output).toContain(service.name);
      expect(output).toContain(String(service.port));

      if (service.routePrefix !== undefined) {
        expect(output).toContain(service.routePrefix);
      }
    }
  });

  it("prints parseable JSON with --json", async () => {
    const registry = loadServiceRegistry();
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["list", "--json"], io: capture.io });
    const parsed = JSON.parse(stdoutText(capture)) as Array<{ name: string; port: number }>;

    expect(exitCode).toBe(0);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.map((service) => service.name)).toEqual(
      registry.services.map((service) => service.name),
    );
    expect(parsed.map((service) => service.port)).toEqual(
      registry.services.map((service) => service.port),
    );
  });
});

describe("info command", () => {
  it("prints a project summary without a name", async () => {
    const registry = loadServiceRegistry();
    const gateway = registry.services.find((service) => service.type === "gateway");
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["info"], io: capture.io });
    const output = stdoutText(capture);

    expect(exitCode).toBe(0);
    expect(output).toContain("Project root:");
    expect(output).toContain("Port range:");
    expect(output).toContain("Gateway:");
    expect(gateway).toBeDefined();
    expect(output).toContain(gateway?.name ?? "");
  });

  it("prints service details for a known name", async () => {
    const registry = loadServiceRegistry();
    const service =
      registry.services.find((entry) => entry.type === "gateway") ?? registry.services[0];
    expect(service).toBeDefined();

    const capture = createCapturedIo();
    const exitCode = await run({ argv: ["info", service?.name ?? ""], io: capture.io });
    const output = stdoutText(capture);

    expect(exitCode).toBe(0);
    expect(output).toContain(service?.name ?? "");
    expect(output).toContain(service?.directory ?? "");
    expect(output).toContain(String(service?.port ?? ""));
  });

  it("prints service details as JSON with --json", async () => {
    const registry = loadServiceRegistry();
    const service = registry.services[0];
    expect(service).toBeDefined();

    const capture = createCapturedIo();
    const exitCode = await run({
      argv: ["info", service?.name ?? "", "--json"],
      io: capture.io,
    });
    const parsed = JSON.parse(stdoutText(capture)) as { name: string; port: number };

    expect(exitCode).toBe(0);
    expect(parsed.name).toBe(service?.name);
    expect(parsed.port).toBe(service?.port);
  });

  it("fails for unknown service names", async () => {
    const capture = createCapturedIo();

    const exitCode = await run({ argv: ["info", "nope-service"], io: capture.io });

    expect(exitCode).toBe(1);
    expect(stderrText(capture)).toContain('Unknown service "nope-service"');
    expect(stderrText(capture)).toContain("Available:");
  });
});
