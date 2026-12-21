import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCanonicalScaffold } from "../packages/cli/src/lib/project/scaffold.js";

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function main(): void {
  try {
    const { targetRoot, fileCount } = buildCanonicalScaffold(workspaceRoot);
    const relativeTarget = path.relative(workspaceRoot, targetRoot);

    console.log(`[OK] Built scaffold with ${fileCount} files in ${relativeTarget}`);
  } catch (error) {
    console.error(
      `[ERROR] Failed to build scaffold: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

main();
