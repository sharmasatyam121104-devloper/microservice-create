#!/usr/bin/env node
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(scriptsDirectory, "..");
const registryPath = path.join(workspaceRoot, "service-registry.json");

function fail(message) {
  console.error(message);
  process.exit(1);
}

function loadRegistry() {
  try {
    const registry = JSON.parse(readFileSync(registryPath, "utf8"));

    if (!Array.isArray(registry.services) || registry.services.length === 0) {
      fail("service-registry.json does not contain any services.");
    }

    return registry;
  } catch (error) {
    fail(`Could not read service-registry.json: ${error instanceof Error ? error.message : error}`);
  }
}

const registry = loadRegistry();
const gateway = registry.services.find((service) => service.type === "gateway");

if (!gateway) {
  fail("service-registry.json does not contain a gateway.");
}

const services = registry.services
  .filter((service) => service.type === "service")
  .sort((left, right) => left.port - right.port);
const targets = [
  { name: gateway.name, url: `http://127.0.0.1:${gateway.port}/health` },
  { name: `${gateway.name}-ready`, url: `http://127.0.0.1:${gateway.port}/ready` },
  ...services.map((service) => ({
    name: service.name,
    url: `http://127.0.0.1:${service.port}/health`,
  })),
];

let hasFailure = false;

for (const target of targets) {
  try {
    const response = await fetch(target.url, { signal: AbortSignal.timeout(3000) });
    const body = await response.text();
    const status = response.ok ? "OK" : "FAIL";

    console.log(`${status} ${target.name} ${response.status} ${body}`);

    if (!response.ok) {
      hasFailure = true;
    }
  } catch (error) {
    hasFailure = true;
    const message = error instanceof Error ? error.message : String(error);

    console.log(`FAIL ${target.name} ${message}`);
  }
}

if (hasFailure) {
  console.log("\nOne or more services are not healthy.");
  process.exit(1);
}

console.log("\nAll services are healthy.");
