import path from "node:path";
import { describe, expect, it } from "vitest";
import { findWorkspaceRoot } from "@microservice-scapfold/config";
import {
  collectScaffoldEntries,
  isFrameworkRoot,
  resolveCliPackageRoot,
  resolveScaffoldSource,
} from "../src/lib/project/scaffold.js";

function toPosix(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

describe("collectScaffoldEntries", () => {
  it("includes framework code and excludes services, artifacts, and fresh-file templates", () => {
    const workspaceRoot = findWorkspaceRoot(process.cwd());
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
    const packageRoot = resolveCliPackageRoot();
    const sourceRoot = resolveScaffoldSource(packageRoot);

    expect(sourceRoot).toBe(findWorkspaceRoot(packageRoot));
    expect(isFrameworkRoot(sourceRoot)).toBe(true);
    expect(path.resolve(sourceRoot)).toBe(path.resolve(findWorkspaceRoot(process.cwd())));
  });

  it("recognizes framework roots", () => {
    expect(isFrameworkRoot(findWorkspaceRoot(process.cwd()))).toBe(true);
    expect(isFrameworkRoot(path.dirname(process.cwd()))).toBe(false);
  });
});
