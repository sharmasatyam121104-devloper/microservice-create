import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const configRoot = path.join(workspaceRoot, "packages", "config");
const stagedConfigRoot = path.join(
  workspaceRoot,
  "packages",
  "cli",
  "node_modules",
  "@microservice-create",
  "config",
);

function main() {
  if (process.argv.includes("--clean")) {
    rmSync(stagedConfigRoot, { recursive: true, force: true });
    console.log("[OK] Cleaned staged bundled config");
    return;
  }

  const configManifestPath = path.join(configRoot, "package.json");
  const configDistPath = path.join(configRoot, "dist");

  if (!existsSync(configManifestPath) || !existsSync(configDistPath)) {
    throw new Error("Config package is not built. Run npm run build:scaffold first.");
  }

  const configManifest = JSON.parse(readFileSync(configManifestPath, "utf8"));
  const dependencyNames = Object.keys(configManifest.dependencies ?? {});

  rmSync(stagedConfigRoot, { recursive: true, force: true });
  mkdirSync(stagedConfigRoot, { recursive: true });
  cpSync(configManifestPath, path.join(stagedConfigRoot, "package.json"));
  cpSync(configDistPath, path.join(stagedConfigRoot, "dist"), { recursive: true });

  for (const dependencyName of dependencyNames) {
    const dependencyRoot = path.join(workspaceRoot, "node_modules", ...dependencyName.split("/"));

    if (!existsSync(path.join(dependencyRoot, "package.json"))) {
      throw new Error(`Runtime dependency is missing from node_modules: ${dependencyName}`);
    }

    cpSync(
      dependencyRoot,
      path.join(stagedConfigRoot, "node_modules", ...dependencyName.split("/")),
      {
        recursive: true,
      },
    );
  }

  console.log(
    `[OK] Staged @microservice-create/config with ${dependencyNames.length} runtime dependency(ies) for packaging`,
  );
}

try {
  main();
} catch (error) {
  console.error(
    `[ERROR] Failed to stage bundled config: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
}
