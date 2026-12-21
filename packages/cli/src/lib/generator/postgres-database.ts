import { spawnSync } from "node:child_process";
import { createColorizer } from "../console/colors.js";
import { postgresAdminUrl } from "./env-prompts.js";

export type PostgresDatabaseStatus = "created" | "exists" | "error";

export interface ScriptResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly status: number | null;
}

export type ScriptRunner = (
  script: string,
  args: readonly string[],
  cwd: string,
) => ScriptResult;

export interface EnsurePostgresDatabaseOptions {
  readonly connectionString: string;
  readonly databaseName: string;
  readonly root: string;
  readonly log: (text: string) => void;
  readonly colors?: boolean;
  readonly runScript?: ScriptRunner;
}

export interface EnsurePostgresDatabaseResult {
  readonly status: PostgresDatabaseStatus;
  readonly message?: string;
}

const DATABASE_CHECK_SCRIPT = `
const path = require("node:path");
const { createRequire } = require("node:module");
const [root, connectionString, databaseName] = process.argv.slice(1);
const requireFromProject = createRequire(path.join(root, "package.json"));
let Client;
try {
  ({ Client } = requireFromProject("pg"));
} catch (error) {
  console.log(JSON.stringify({ status: "error", message: String((error && error.message) || error) }));
  process.exit(0);
}
const escaped = '"' + databaseName.replace(/"/g, '""') + '"';
const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
(async () => {
  try {
    await client.connect();
    const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [databaseName]);
    if (found.rowCount && found.rowCount > 0) {
      console.log(JSON.stringify({ status: "exists" }));
      return;
    }
    await client.query("CREATE DATABASE " + escaped);
    console.log(JSON.stringify({ status: "created" }));
  } catch (error) {
    console.log(JSON.stringify({ status: "error", message: String((error && error.message) || error) }));
  } finally {
    try {
      await client.end();
    } catch {}
  }
})();
`;

export function defaultPostgresScriptRunner(
  script: string,
  args: readonly string[],
  cwd: string,
): ScriptResult {
  const result = spawnSync(process.execPath, ["-e", script, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 10000,
  });

  return {
    stdout: typeof result.stdout === "string" ? result.stdout : "",
    stderr: typeof result.stderr === "string" ? result.stderr : "",
    status: result.status,
  };
}

export function ensurePostgresDatabase(
  options: EnsurePostgresDatabaseOptions,
): EnsurePostgresDatabaseResult {
  const colors = createColorizer(options.colors ?? false);
  const identifier = options.databaseName;

  if (!/^[a-z][a-z0-9_]*$/.test(identifier)) {
    options.log(
      colors.yellow(
        `[WARN] Database ${identifier} does not exist and could not be created automatically. Run in Postgres: CREATE DATABASE ${identifier};`,
      ),
    );
    return { status: "error", message: "Invalid database name." };
  }

  const runScript = options.runScript ?? defaultPostgresScriptRunner;
  const adminUrl = postgresAdminUrl(options.connectionString);
  const candidates = [adminUrl];
  if (adminUrl.includes("localhost")) {
    candidates.push(adminUrl.replace("localhost", "127.0.0.1"));
  }

  let parsed: EnsurePostgresDatabaseResult = {
    status: "error",
    message: "Database check failed without output.",
  };

  for (const candidateUrl of candidates) {
    const result = runScript(
      DATABASE_CHECK_SCRIPT,
      [options.root, candidateUrl, identifier],
      options.root,
    );
    const output = result.stdout.trim().split("\n").filter(Boolean).at(-1) ?? result.stderr.trim();

    try {
      const candidate = JSON.parse(output) as EnsurePostgresDatabaseResult;
      parsed =
        candidate.status === "created" ||
        candidate.status === "exists" ||
        candidate.status === "error"
          ? candidate
          : { status: "error", message: "Unexpected database check response." };
    } catch {
      parsed = { status: "error", message: output || "Database check failed without output." };
    }

    if (parsed.status !== "error") {
      break;
    }
  }

  if (parsed.status === "created") {
    options.log(colors.green(`[OK] Database created: ${identifier}`));
  } else if (parsed.status === "exists") {
    options.log(colors.green(`[OK] Database already exists: ${identifier}`));
  } else {
    options.log(
      colors.yellow(
        `[WARN] Database ${identifier} does not exist and could not be created automatically. Run in Postgres: CREATE DATABASE ${identifier};`,
      ),
    );
  }

  return parsed;
}
