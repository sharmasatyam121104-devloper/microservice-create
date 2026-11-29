export interface DatabaseSurgeryContext {
  readonly serviceName: string;
  readonly schemaVarName: string;
  readonly databaseName: string;
}

const APP_DB_IMPORT = 'import { getDatabaseStatus, isDatabaseReady } from "./config/database.js";';
const SERVER_DB_IMPORT =
  'import { connectToDatabase, disconnectFromDatabase } from "./config/database.js";';
const ENV_IMPORT = 'import { env } from "./config/env.js";';

const NO_DB_READY_BLOCK = `  app.get("/ready", (_request: Request, response: Response) => {
    const readiness: HealthResponse = {
      status: "ok",
      service: env.serviceName,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: "not-configured",
      redis: "not-configured",
    };

    response.status(200).json(readiness);
  });`;

const DB_READY_BLOCK = `  app.get("/ready", (_request: Request, response: Response) => {
    const databaseReady = isDatabaseReady();
    const readiness: HealthResponse = {
      status: databaseReady ? "ok" : "degraded",
      service: env.serviceName,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database: getDatabaseStatus(),
      redis: "not-configured",
    };

    response.status(databaseReady ? 200 : 503).json(readiness);
  });`;

const SERVER_CONNECT_LISTEN_PATTERN = /^[ ]*server = app\.listen\(env\.PORT, \(\) => \{$/m;
const SERVER_STOPPED_LOG_PATTERN = /^[ ]*logger\.info\("[^"]* stopped"\);$/m;
const SERVER_CONNECT_CALL_PATTERN =
  /^[ ]*await connectToDatabase\(\{\r?\n(?:[ ]+.*\r?\n)+?[ ]*\}\);\r?\n\r?\n/m;
const SERVER_DISCONNECT_CALL_PATTERN = /^[ ]*await disconnectFromDatabase\(logger\);\r?\n/m;

const HEALTH_TEST_NO_DB_BLOCK = `  it("returns readiness without a database dependency", async () => {
    const response = await request(app).get("/ready");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });`;

const HEALTH_TEST_DB_BLOCK = `  it("reports degraded readiness when MongoDB is not connected", async () => {
    const response = await request(app).get("/ready");

    expect(response.status).toBe(503);
    expect(response.body.status).toBe("degraded");
    expect(response.body.database).toBe("disconnected");
  });`;

const README_STORAGE_LINE =
  "- Storage: in-memory example repository (data resets when the process restarts)";

function surgeryError(filePath: string, hint: string): Error {
  return new Error(
    `Could not update ${filePath} automatically: ${hint} Update it manually and re-run.`,
  );
}

function mongodbEnvLines(databaseName: string): string {
  return `  MONGODB_URI: z
    .string()
    .min(1)
    .default("mongodb://127.0.0.1:27017/${databaseName}"),
  MONGODB_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  MONGODB_MAX_RETRIES: z.coerce.number().int().min(0).default(5),`;
}

export function enableEnvDatabase(source: string, context: DatabaseSurgeryContext): string {
  const filePath = "src/config/env.ts";

  if (source.includes("MONGODB_URI")) {
    throw surgeryError(filePath, "the schema already contains MONGODB_URI.");
  }

  const anchor = `const ${context.schemaVarName}EnvSchema = commonEnvSchema.extend({`;
  const anchorIndex = source.indexOf(anchor);

  if (anchorIndex === -1) {
    throw surgeryError(
      filePath,
      `the ${context.schemaVarName}EnvSchema declaration was not found.`,
    );
  }

  const endIndex = source.indexOf("\n});", anchorIndex);

  if (endIndex === -1) {
    throw surgeryError(filePath, "the end of the environment schema was not found.");
  }

  return `${source.slice(0, endIndex)}\n${mongodbEnvLines(context.databaseName)}${source.slice(endIndex)}`;
}

export function disableEnvDatabase(source: string): string {
  const filePath = "src/config/env.ts";

  if (!source.includes("MONGODB_URI")) {
    throw surgeryError(filePath, "the schema does not contain MONGODB_URI.");
  }

  const pattern =
    /\n\x20{2}MONGODB_URI: z\n[\s\S]*?\x20{2}MONGODB_MAX_RETRIES: z\.coerce\.number\(\)\.int\(\)\.min\(0\)\.default\(5\),/;
  const updated = source.replace(pattern, "");

  if (updated === source) {
    throw surgeryError(filePath, "the MONGODB_URI block did not match the generated layout.");
  }

  return updated;
}

export function enableAppDatabase(source: string): string {
  const filePath = "src/app.ts";

  if (source.includes("isDatabaseReady()")) {
    throw surgeryError(filePath, "the /ready handler is already database-aware.");
  }

  if (!source.includes(NO_DB_READY_BLOCK)) {
    throw surgeryError(
      filePath,
      "the generated /ready handler was modified; add the database status wiring yourself.",
    );
  }

  if (!source.includes(ENV_IMPORT)) {
    throw surgeryError(filePath, "the env import was not found.");
  }

  const withImport = source.replace(ENV_IMPORT, `${APP_DB_IMPORT}\n${ENV_IMPORT}`);
  return withImport.replace(NO_DB_READY_BLOCK, DB_READY_BLOCK);
}

export function disableAppDatabase(source: string): string {
  const filePath = "src/app.ts";

  if (!source.includes("isDatabaseReady()")) {
    throw surgeryError(filePath, "the /ready handler is not database-aware.");
  }

  if (!source.includes(DB_READY_BLOCK)) {
    throw surgeryError(
      filePath,
      "the database-aware /ready handler was modified; revert it yourself.",
    );
  }

  const withoutImport = source.replace(`${APP_DB_IMPORT}\n`, "");
  return withoutImport.replace(DB_READY_BLOCK, NO_DB_READY_BLOCK);
}

function wrapLegacyStartServer(lines: readonly string[], openIndex: number): string[] {
  const result = [...lines];

  if (result[openIndex + 1]?.trim() === "try {") {
    result[openIndex] = "async function startServer(): Promise<void> {";
    return result;
  }

  let depth = 0;
  let closeIndex = -1;

  for (let index = openIndex; index < result.length; index += 1) {
    for (const character of result[index] ?? "") {
      if (character === "{") {
        depth += 1;
      } else if (character === "}") {
        depth -= 1;
      }
    }

    if (index > openIndex && depth === 0) {
      closeIndex = index;
      break;
    }
  }

  if (closeIndex === -1) {
    throw surgeryError(filePathOfServer(), "the end of startServer was not found.");
  }

  const displayMatch = /"([^"]+) started"/.exec(result.slice(openIndex, closeIndex).join("\n"));
  const display = displayMatch?.[1] ?? "Service";

  result[openIndex] = "async function startServer(): Promise<void> {";
  result.splice(openIndex + 1, 0, "  try {");
  result.splice(
    closeIndex + 1,
    0,
    "  } catch (error) {",
    `    logger.fatal({ err: error }, "${display} failed to start");`,
    "    process.exit(1);",
    "  }",
  );

  return result;
}

function filePathOfServer(): string {
  return "src/server.ts";
}

export function enableServerDatabase(source: string): string {
  const filePath = filePathOfServer();

  if (source.includes("connectToDatabase(")) {
    throw surgeryError(filePath, "the server already connects to a database.");
  }

  if (!source.includes(ENV_IMPORT)) {
    throw surgeryError(filePath, "the env import was not found.");
  }

  const lines = source.split("\n");
  const openIndex = lines.findIndex(
    (line) => line.includes("function startServer(") && line.trimEnd().endsWith("{"),
  );

  if (openIndex === -1) {
    throw surgeryError(filePath, "the startServer declaration was not found.");
  }

  const isAsync = (lines[openIndex] ?? "").startsWith("async ");
  const working = isAsync ? [...lines] : wrapLegacyStartServer(lines, openIndex);

  if (isAsync && working[openIndex + 1]?.trim() !== "try {") {
    throw surgeryError(
      filePath,
      "the startServer body was modified; add the connectToDatabase call yourself.",
    );
  }

  const listenIndex = working.findIndex((line) => SERVER_CONNECT_LISTEN_PATTERN.test(line));

  if (listenIndex === -1) {
    throw surgeryError(
      filePath,
      "the app.listen call was modified; add the connectToDatabase call yourself.",
    );
  }

  const indent = /^[ ]*/.exec(working[listenIndex] ?? "")?.[0] ?? "";
  working.splice(
    listenIndex,
    0,
    `${indent}await connectToDatabase({`,
    `${indent}  uri: env.MONGODB_URI,`,
    `${indent}  logger,`,
    `${indent}  connectTimeoutMs: env.MONGODB_CONNECT_TIMEOUT_MS,`,
    `${indent}  maxRetries: env.MONGODB_MAX_RETRIES,`,
    `${indent}});`,
    "",
  );

  const stoppedIndex = working.findIndex((line) => SERVER_STOPPED_LOG_PATTERN.test(line));

  if (stoppedIndex === -1) {
    throw surgeryError(
      filePath,
      "the shutdown log statement was modified; add the disconnectFromDatabase call yourself.",
    );
  }

  const stoppedIndent = /^[ ]*/.exec(working[stoppedIndex] ?? "")?.[0] ?? "";
  working.splice(stoppedIndex, 0, `${stoppedIndent}await disconnectFromDatabase(logger);`);

  let updated = working.join("\n");
  updated = updated.replace(ENV_IMPORT, `${SERVER_DB_IMPORT}\n${ENV_IMPORT}`);

  if (/^startServer\(\);$/m.test(updated)) {
    updated = updated.replace(/^startServer\(\);$/m, "void startServer();");
  }

  return updated;
}

export function disableServerDatabase(source: string): string {
  const filePath = filePathOfServer();

  if (!source.includes("connectToDatabase(")) {
    throw surgeryError(filePath, "the server does not connect to a database.");
  }

  const withoutConnect = source.replace(SERVER_CONNECT_CALL_PATTERN, "");

  if (withoutConnect === source) {
    throw surgeryError(filePath, "the connectToDatabase call was modified; remove it yourself.");
  }

  if (!withoutConnect.includes(SERVER_DB_IMPORT)) {
    throw surgeryError(filePath, "the database import was not found.");
  }

  const withoutImport = withoutConnect.replace(`${SERVER_DB_IMPORT}\n`, "");
  const withoutDisconnect = withoutImport.replace(SERVER_DISCONNECT_CALL_PATTERN, "");

  if (withoutDisconnect === withoutImport) {
    throw surgeryError(filePath, "the disconnectFromDatabase call was not found.");
  }

  return withoutDisconnect;
}

export function enableHealthTestDatabase(source: string): string {
  const filePath = "tests/health.test.ts";

  if (source.includes("reports degraded readiness when MongoDB is not connected")) {
    throw surgeryError(filePath, "the readiness test already expects a database.");
  }

  if (!source.includes(HEALTH_TEST_NO_DB_BLOCK)) {
    throw surgeryError(
      filePath,
      "the generated readiness test was modified; update its expectations yourself.",
    );
  }

  return source.replace(HEALTH_TEST_NO_DB_BLOCK, HEALTH_TEST_DB_BLOCK);
}

export function disableHealthTestDatabase(source: string): string {
  const filePath = "tests/health.test.ts";

  if (!source.includes("reports degraded readiness when MongoDB is not connected")) {
    throw surgeryError(filePath, "the readiness test does not expect a database.");
  }

  if (!source.includes(HEALTH_TEST_DB_BLOCK)) {
    throw surgeryError(
      filePath,
      "the database readiness test was modified; update its expectations yourself.",
    );
  }

  return source.replace(HEALTH_TEST_DB_BLOCK, HEALTH_TEST_NO_DB_BLOCK);
}

export function enableEnvExampleDatabase(source: string, context: DatabaseSurgeryContext): string {
  const filePath = ".env.example";

  if (source.includes("MONGODB_URI=")) {
    throw surgeryError(filePath, "MONGODB_URI is already listed.");
  }

  const match = /^PORT=\d+$/m.exec(source);

  if (!match) {
    throw surgeryError(filePath, "the PORT line was not found.");
  }

  const insertion = [
    "",
    `MONGODB_URI=mongodb://127.0.0.1:27017/${context.databaseName}`,
    "MONGODB_CONNECT_TIMEOUT_MS=5000",
    "MONGODB_MAX_RETRIES=5",
  ].join("\n");

  const insertAt = match.index + match[0].length;
  return `${source.slice(0, insertAt)}${insertion}${source.slice(insertAt)}`;
}

export function disableEnvExampleDatabase(source: string): string {
  const filePath = ".env.example";

  if (!source.includes("MONGODB_URI=")) {
    throw surgeryError(filePath, "MONGODB_URI is not listed.");
  }

  const pattern = /\nMONGODB_URI=[^\n]*\nMONGODB_CONNECT_TIMEOUT_MS=5000\nMONGODB_MAX_RETRIES=5/;
  const updated = source.replace(pattern, "");

  if (updated === source) {
    throw surgeryError(filePath, "the MONGODB lines did not match the generated layout.");
  }

  return updated;
}

export function enableReadmeDatabase(source: string, context: DatabaseSurgeryContext): string {
  const filePath = "README.md";

  if (source.includes("- Database: `")) {
    throw surgeryError(filePath, "the Database line already exists.");
  }

  if (!source.includes(README_STORAGE_LINE)) {
    throw surgeryError(filePath, "the Storage line was not found.");
  }

  return source.replace(README_STORAGE_LINE, `- Database: \`${context.databaseName}\``);
}

export function disableReadmeDatabase(source: string, context: DatabaseSurgeryContext): string {
  const filePath = "README.md";
  const databaseLine = `- Database: \`${context.databaseName}\``;

  if (!source.includes(databaseLine)) {
    if (source.includes("- Database: `")) {
      throw surgeryError(filePath, "the Database line does not mention this database name.");
    }

    throw surgeryError(filePath, "the Database line was not found.");
  }

  return source.replace(databaseLine, README_STORAGE_LINE);
}

export function enablePackageDatabase(source: string): string {
  const filePath = "package.json";

  if (/"mongoose"\s*:/.test(source)) {
    throw surgeryError(filePath, "mongoose is already a dependency.");
  }

  const zodPattern = /^ {4}"zod": /m;

  if (!zodPattern.test(source)) {
    throw surgeryError(filePath, "the zod dependency line was not found.");
  }

  return source.replace(zodPattern, '    "mongoose": "9.11.4",\n    "zod": ');
}

export function disablePackageDatabase(source: string): string {
  const filePath = "package.json";

  if (!/"mongoose"\s*:/.test(source)) {
    throw surgeryError(filePath, "mongoose is not a dependency.");
  }

  const updated = source.replace(/^ {4}"mongoose": "[^"]+",?\r?\n/m, "");

  if (updated === source) {
    throw surgeryError(filePath, "the mongoose dependency line did not match the layout.");
  }

  return updated;
}
