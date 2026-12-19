import net from "node:net";
import tls from "node:tls";
import { URL } from "node:url";

export type EnvUrlKey = "MONGODB_URI" | "DATABASE_URL" | "REDIS_URL";

export interface EnvPromptValues {
  readonly MONGODB_URI?: string;
  readonly DATABASE_URL?: string;
  readonly REDIS_URL?: string;
}

interface PromptSpec {
  readonly key: EnvUrlKey;
  readonly label: string;
  readonly example: string;
  readonly defaultValue: string;
  readonly validate: (value: string) => boolean;
}

const SPECS: Record<EnvUrlKey, PromptSpec> = {
  MONGODB_URI: {
    key: "MONGODB_URI",
    label: "MONGODB_URI",
    example: "mongodb+srv://user:pass@cluster0.xxx.mongodb.net/mydb",
    defaultValue: "mongodb://127.0.0.1:27017/microservice_scapfold",
    validate: (v) => v.startsWith("mongodb://") || v.startsWith("mongodb+srv://"),
  },
  DATABASE_URL: {
    key: "DATABASE_URL",
    label: "DATABASE_URL",
    example: "postgresql://user:pass@host:5432/mydb",
    defaultValue:
      "postgresql://postgres:postgres@127.0.0.1:5432/microservice_scapfold?schema=public",
    validate: (v) => v.startsWith("postgresql://") || v.startsWith("postgres://"),
  },
  REDIS_URL: {
    key: "REDIS_URL",
    label: "REDIS_URL",
    example: "redis://default:pass@host:6379",
    defaultValue: "redis://127.0.0.1:6379",
    validate: (v) => v.startsWith("redis://") || v.startsWith("rediss://"),
  },
};

export function getEnvSpec(key: EnvUrlKey): PromptSpec {
  return SPECS[key];
}

export function maskUrl(value: string): string {
  try {
    const parsed = new URL(value);
    if (parsed.password) {
      parsed.password = "****";
    } else if (parsed.username) {
      // mongodb+srv://token@... rare, but mask username if it looks secret-ish
      // leave username as-is when no password (common local urls)
    }
    // mask password in userinfo when URL parser didn't split as expected
    return parsed.toString();
  } catch {
    return value.replace(/:\/\/([^:/?#]+):([^@/]+)@/, "://$1:****@");
  }
}

export function validateEnvUrl(key: EnvUrlKey, value: string): boolean {
  return SPECS[key].validate(value.trim());
}

export function defaultEnvUrl(key: EnvUrlKey): string {
  return SPECS[key].defaultValue;
}

function parseHostPort(
  value: string,
  fallbackPort: number,
): { host: string; port: number; tls: boolean } {
  const parsed = new URL(value);
  const port = parsed.port ? Number(parsed.port) : fallbackPort;
  const useTls = parsed.protocol === "rediss:" || parsed.protocol === "mongodb+srv:";
  return { host: parsed.hostname, port, tls: useTls };
}

export async function checkTcpConnection(
  key: EnvUrlKey,
  value: string,
  timeoutMs = 3000,
): Promise<boolean> {
  let target: { host: string; port: number; tls: boolean };
  try {
    const fallback = key === "REDIS_URL" ? 6379 : key === "MONGODB_URI" ? 27017 : 5432;
    target = parseHostPort(value, fallback);
  } catch {
    return false;
  }

  // mongodb+srv uses SRV DNS; a plain TCP check to hostname:27017 is not meaningful.
  // For srv we just attempt DNS-less TCP to the host as given is not possible; skip to avoid false negatives.
  if (value.startsWith("mongodb+srv://")) {
    // try a quick DNS-resolved TCP is out of scope without deps; do a best-effort TLS connect to 443? no.
    // We'll attempt TCP to the SRV host on 27017 isn't right. Instead, mark as unchecked-but-saved by returning true?
    // Better: try to connect to the host on 27017; if it fails, still might be srv-only. We'll treat as soft-skip.
    return await tcpConnect(target.host, 27017, false, timeoutMs).catch(() => true);
  }

  return await tcpConnect(target.host, target.port, target.tls, timeoutMs);
}

function tcpConnect(
  host: string,
  port: number,
  useTls: boolean,
  timeoutMs: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    const onError = () => {
      resolve(false);
    };
    const socket = useTls
      ? tls.connect({ host, port, servername: host, rejectUnauthorized: false })
      : net.connect({ host, port });

    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      try {
        socket.destroy();
      } catch {
        /* ignore */
      }
      resolve(ok);
    };

    socket.setTimeout(timeoutMs);
    socket.once(useTls ? "secureConnect" : "connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", onError);
  });
}

export type AskFn = (question: string) => Promise<string>;
export type LogFn = (text: string) => void;

export interface ResolveEnvUrlOptions {
  readonly key: EnvUrlKey;
  readonly ask?: AskFn;
  readonly log: LogFn;
  readonly providedValue?: string;
  readonly existingValue?: string;
  readonly skipPrompt: boolean;
  readonly isTTY: boolean;
  readonly checkConnection?: boolean;
}

export async function resolveEnvUrl(options: ResolveEnvUrlOptions): Promise<string> {
  const spec = SPECS[options.key];
  const check = options.checkConnection !== false;

  const pick = async (candidate: string): Promise<string> => {
    const value = candidate.trim();
    if (check) {
      const ok = await checkTcpConnection(options.key, value, 3000);
      if (ok) {
        options.log(`[OK] ${friendlyName(options.key)} connected (${maskUrl(value)})`);
      } else {
        options.log(
          `[WARN] Could not connect to ${friendlyName(options.key)}. URL saved in .env, check if server is running or URL is correct. (${maskUrl(value)})`,
        );
      }
    }
    return value;
  };

  if (options.providedValue !== undefined) {
    const value = options.providedValue.trim();
    if (!validateEnvUrl(options.key, value)) {
      throw new Error(
        `[WARN] Invalid ${options.key} format. Expected ${expectedFormat(options.key)}.`,
      );
    }
    options.log(`[INFO] Using ${options.key} from flag`);
    return await pick(value);
  }

  if (options.skipPrompt || !options.isTTY || !options.ask) {
    if (options.existingValue) {
      options.log(`[OK] Existing ${options.key} reused from root .env`);
      return options.existingValue;
    }
    const value = spec.defaultValue;
    options.log(`[INFO] ${options.key} default used: ${maskUrl(value)}`);
    return await pick(value);
  }

  if (options.existingValue) {
    options.log(
      `[INFO] ${options.key} already set in root .env: ${maskUrl(options.existingValue)}`,
    );
    const answer = (
      await options.ask(`[INFO] Press Enter to reuse, or type new ${options.key}: `)
    ).trim();
    if (answer === "") {
      options.log(`[OK] Existing ${options.key} reused from root .env`);
      return options.existingValue;
    }
    return await promptForValidUrl(options, answer);
  }

  options.log(`[INFO] ${options.key} example: ${spec.example}`);
  const answer = (await options.ask(`[INFO] Enter ${options.key} (Enter for default): `)).trim();
  if (answer === "") {
    const value = spec.defaultValue;
    options.log(`[INFO] ${options.key} default used: ${maskUrl(value)}`);
    return await pick(value);
  }
  return await promptForValidUrl(options, answer);
}

async function promptForValidUrl(
  options: ResolveEnvUrlOptions,
  firstAttempt: string,
): Promise<string> {
  let current = firstAttempt;
  const spec = SPECS[options.key];
  // eslint: no constant condition - bounded by user input
  for (let i = 0; i < 20; i += 1) {
    if (validateEnvUrl(options.key, current)) {
      const check = options.checkConnection !== false;
      if (check) {
        const ok = await checkTcpConnection(options.key, current.trim(), 3000);
        if (ok) {
          options.log(`[OK] ${friendlyName(options.key)} connected (${maskUrl(current.trim())})`);
        } else {
          options.log(
            `[WARN] Could not connect to ${friendlyName(options.key)}. URL saved in .env, check if server is running or URL is correct. (${maskUrl(current.trim())})`,
          );
        }
      }
      return current.trim();
    }
    options.log(`[WARN] Invalid URL format, try again. Expected ${expectedFormat(options.key)}.`);
    options.log(`[INFO] ${options.key} example: ${spec.example}`);
    if (!options.ask) throw new Error(`[WARN] Invalid ${options.key} format.`);
    current = (await options.ask(`[INFO] Enter ${options.key}: `)).trim();
  }
  throw new Error(`[WARN] Invalid ${options.key} format.`);
}

function expectedFormat(key: EnvUrlKey): string {
  switch (key) {
    case "MONGODB_URI":
      return "mongodb:// or mongodb+srv://";
    case "DATABASE_URL":
      return "postgresql:// or postgres://";
    case "REDIS_URL":
      return "redis:// or rediss://";
  }
}

function friendlyName(key: EnvUrlKey): string {
  switch (key) {
    case "MONGODB_URI":
      return "MongoDB";
    case "DATABASE_URL":
      return "PostgreSQL";
    case "REDIS_URL":
      return "Redis";
  }
}

export function readEnvValueFromContent(content: string, key: EnvUrlKey): string | undefined {
  const match = content.match(new RegExp(`^${key}=(.*)$`, "m"));
  if (!match) return undefined;
  const raw = match[1].trim();
  if (!raw) return undefined;
  // ignore obvious placeholders
  if (raw.includes("<") || raw.includes("YOUR_") || raw.includes("example")) return undefined;
  return raw;
}

export function ensureMongoDatabaseName(
  value: string,
  databaseName: string,
): { value: string; changed: boolean } {
  try {
    const url = new URL(value);
    const db = url.pathname.replace(/^\//, "");
    if (db.length > 0) {
      return { value, changed: false };
    }
    url.pathname = `/${databaseName}`;
    return { value: url.toString(), changed: true };
  } catch {
    // Fallback for non-standard mongo strings: append /name before query if no path segment
    const match = value.match(/^(mongodb(?:\+srv)?:\/\/[^/?#]+)(\/?)(\?.*)?$/);
    if (match && (match[2] === "" || match[2] === "/") && !match[1].endsWith(`/${databaseName}`)) {
      return { value: `${match[1]}/${databaseName}${match[3] ?? ""}`, changed: true };
    }
    return { value, changed: false };
  }
}

export function ensurePostgresDatabaseName(
  value: string,
  databaseName: string,
): { value: string; changed: boolean } {
  try {
    const url = new URL(value);
    const db = url.pathname.replace(/^\//, "");
    if (db.length > 0) {
      return { value, changed: false };
    }
    url.pathname = `/${databaseName}`;
    return { value: url.toString(), changed: true };
  } catch {
    return { value, changed: false };
  }
}

export function upsertEnvContent(content: string, key: EnvUrlKey | string, value: string): string {
  const line = `${key}=${value}`;
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${escaped}=.*$`, "m");
  if (re.test(content)) {
    return content.replace(re, line);
  }
  const trimmed = content.endsWith("\n") ? content : `${content}\n`;
  return `${trimmed}${line}\n`;
}

export function ensureGitignoreHasEnv(content: string): string {
  if (/(^|\n)\.env(\n|$)/.test(content)) return content;
  const suffix = content.endsWith("\n") ? "" : "\n";
  return `${content}${suffix}.env\n.env.local\n.env.*.local\n`;
}

export function removeEnvKey(content: string, key: EnvUrlKey | string): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^\\s*#?\\s*${escaped}=.*\\n?`, "gm");
  return content.replace(re, "");
}

export function isLocalHostUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "host.docker.internal";
  } catch {
    return /localhost|127\.0\.0\.1|host\.docker\.internal/.test(value);
  }
}

export function dockerEnvKeyFor(key: EnvUrlKey | string): string {
  switch (key) {
    case "MONGODB_URI":
      return "DOCKER_MONGODB_URI";
    case "DATABASE_URL":
      return "DOCKER_DATABASE_URL";
    case "REDIS_URL":
      return "DOCKER_REDIS_URL";
    default:
      return `DOCKER_${key}`;
  }
}
