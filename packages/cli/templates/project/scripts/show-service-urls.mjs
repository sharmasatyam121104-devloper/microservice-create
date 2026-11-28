import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDirectory = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(scriptsDirectory, "..");
const registryPath = path.join(workspaceRoot, "service-registry.json");

const nodeProcess = globalThis.process;
const logLine = globalThis.console.log;
const useColor = nodeProcess.env.NO_COLOR === undefined;
const paint = (code, text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
const green = (text) => paint(32, text);
const yellow = (text) => paint(33, text);
const cyan = (text) => paint(36, text);

try {
  const registry = JSON.parse(readFileSync(registryPath, "utf8"));
  const gateway = registry.services.find((service) => service.type === "gateway");
  const auth = registry.services.find(
    (service) =>
      service.type === "service" &&
      (service.name === "auth-service" ||
        service.slug === "auth" ||
        service.routePrefix === "/api/v1/auth"),
  );

  if (!gateway || !auth) {
    logLine(yellow("⚠ Auth service is not registered yet; URL table skipped."));
    nodeProcess.exit(0);
  }

  const mode = nodeProcess.argv[2] ?? "all";
  const gatewayRunning = mode === "all" || mode === "gateway";
  const gatewayBase = `http://localhost:${gateway.port}`;
  const authBase = `http://localhost:${auth.port}`;
  const apiBase = gatewayRunning ? gatewayBase : authBase;
  const routePrefix = auth.routePrefix ?? "/api/v1/auth";

  logLine(green("🚀 Services Running:"));
  logLine(
    `  Gateway:      ${
      gatewayRunning ? cyan(gatewayBase) : yellow(`${gatewayBase} (not running)`)
    }`,
  );
  logLine(`  Auth Service: ${cyan(authBase)}`);
  logLine("");
  logLine(cyan("🧪 Test URLs - Copy and test:"));
  logLine(`  Register:     POST ${cyan(`${apiBase}${routePrefix}/register`)}`);
  logLine(`  Login:        POST ${cyan(`${apiBase}${routePrefix}/login`)}`);
  logLine(
    `  Health:       GET  ${cyan(gatewayRunning ? `${gatewayBase}/health` : `${authBase}/health`)}`,
  );
  logLine(`  Auth Health:  GET  ${cyan(`${authBase}/health`)}`);
  logLine("");
  logLine(yellow("💡 Test with PowerShell:"));
  logLine(
    `  ${cyan(
      `Invoke-RestMethod -Uri ${apiBase}${routePrefix}/register -Method POST -ContentType "application/json" -Body '{"email":"test@test.com","password":"Test1234","name":"Test"}'`,
    )}`,
  );

  if (!gatewayRunning) {
    logLine("");
    logLine(yellow(`⚠ Gateway is NOT running. Test on ${authBase}, not ${gateway.port}`));
  }
} catch (error) {
  logLine(
    yellow(
      `⚠ Could not print service URLs: ${error instanceof Error ? error.message : String(error)}`,
    ),
  );
}
