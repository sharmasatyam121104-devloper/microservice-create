import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspaceRoot } from "@microservice-create/config";
import { afterEach, describe, expect, it } from "vitest";
import {
  collectScaffoldEntries,
  findScaffoldDifferences,
  isFrameworkRoot,
  resolveScaffoldSource,
} from "../src/lib/project/scaffold.js";

const fixtureRoots: string[] = [];

function writeFixtureFile(root: string, relativePath: string, content = "fixture\n"): void {
  const targetPath = path.join(root, relativePath);
  mkdirSync(path.dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, content);
}

function createFixtureRoot(): string {
  const base = mkdtempSync(path.join(os.tmpdir(), "msc-scaffold-"));
  fixtureRoots.push(base);
  const root = path.join(base, "workspace");
  mkdirSync(root, { recursive: true });

  writeFixtureFile(
    root,
    "package.json",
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
  for (const fileName of [
    "tsconfig.json",
    "eslint.config.js",
    ".prettierrc.json",
    ".gitignore",
    ".env.example",
    "docker-compose.yml",
    "README.md",
    "service-registry.json",
    "package-lock.json",
  ]) {
    writeFixtureFile(root, fileName);
  }

  writeFixtureFile(root, "scripts/dev-all.mjs");
  writeFixtureFile(root, "scripts/generate-service.ts");
  writeFixtureFile(root, "scripts/build-scaffold.ts");

  writeFixtureFile(root, "packages/config/src/index.ts");
  writeFixtureFile(root, "packages/cli/src/index.ts");
  writeFixtureFile(root, "packages/cli/templates/service/package.json.template");
  writeFixtureFile(root, "packages/cli/templates/service-auth/package.json.template");
  writeFixtureFile(root, "packages/config/node_modules/dep/index.js");
  writeFixtureFile(root, "packages/config/dist/index.js");

  writeFixtureFile(root, "apps/api-gateway/package.json");
  writeFixtureFile(root, "apps/api-gateway/src/app.ts");
  writeFixtureFile(root, "apps/services/products/package.json");
  writeFixtureFile(root, "apps/services/notification2/package.json");

  return root;
}

afterEach(() => {
  while (fixtureRoots.length > 0) {
    const root = fixtureRoots.pop();
    if (root !== undefined) {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

function toPosix(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

describe("collectScaffoldEntries", () => {
  it("includes framework code and excludes services, artifacts, and fresh-file templates", () => {
    const workspaceRoot = createFixtureRoot();
    const targets = collectScaffoldEntries(workspaceRoot).map((entry) => toPosix(entry.target));

    expect(targets).toContain("tsconfig.json");
    expect(targets).toContain("eslint.config.js");
    expect(targets).toContain(".prettierrc.json");
    expect(targets).toContain(".gitignore");
    expect(targets).toContain("scripts/dev-all.mjs");
    expect(targets).toContain("scripts/generate-service.ts");
    expect(targets).toContain("packages/config/src/index.ts");
    expect(targets).toContain("packages/cli/templates/service/package.json.template");
    expect(targets).toContain("packages/cli/templates/service-auth/package.json.template");
    expect(targets).toContain("apps/api-gateway/src/app.ts");

    expect(targets.some((target) => target.startsWith("apps/services/"))).toBe(false);
    expect(targets.some((target) => target.includes("node_modules"))).toBe(false);
    expect(targets.some((target) => target.includes("/dist/"))).toBe(false);
    expect(targets.some((target) => target.includes("notification2"))).toBe(false);
    expect(targets).not.toContain("package.json");
    expect(targets).not.toContain("service-registry.json");
    expect(targets).not.toContain(".env.example");
    expect(targets).not.toContain("docker-compose.yml");
    expect(targets).not.toContain("README.md");
    expect(targets).not.toContain("scripts/build-scaffold.ts");
    expect(targets).not.toContain("package-lock.json");
  });
});

describe("resolveScaffoldSource", () => {
  it("uses the live workspace root when running from a source checkout", () => {
    const root = createFixtureRoot();
    const packageRoot = path.join(root, "packages", "cli");
    const sourceRoot = resolveScaffoldSource(packageRoot);

    expect(path.resolve(sourceRoot)).toBe(path.resolve(findWorkspaceRoot(packageRoot)));
    expect(isFrameworkRoot(sourceRoot)).toBe(true);
    expect(path.resolve(sourceRoot)).toBe(path.resolve(root));
  });

  it("recognizes framework roots", () => {
    const root = createFixtureRoot();
    expect(isFrameworkRoot(root)).toBe(true);
    expect(isFrameworkRoot(path.dirname(root))).toBe(false);
  });
});

describe("packaged scaffold", () => {
  it("is present and matches the live source", () => {
    const workspaceRoot = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
      "..",
      "..",
    );
    const differences = findScaffoldDifferences(workspaceRoot);

    if (differences.length > 0) {
      const preview = differences.slice(0, 10).join("\n  ");
      const remaining = differences.length > 10 ? `\n  ...and ${differences.length - 10} more` : "";

      throw new Error(
        `Scaffold is missing or stale (${differences.length} difference(s)):\n  ` +
          `${preview}${remaining}\n\nRun "npm run build:scaffold" to regenerate it.`,
      );
    }

    expect(differences).toEqual([]);
  });
});
