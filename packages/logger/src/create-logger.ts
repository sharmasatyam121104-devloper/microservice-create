import path from "node:path";
import pino, { type Logger, type LoggerOptions, type TransportTargetOptions } from "pino";

export type LogLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";

export type NodeEnvironment = "development" | "test" | "production";

export interface CreateLoggerOptions {
  serviceName: string;
  level: LogLevel;
  environment: NodeEnvironment;
  logToFile: boolean;
  logDirectory: string;
}

const REDACTED_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers.set-cookie",
  "request.headers.authorization",
  "request.headers.cookie",
  "response.headers.set-cookie",
];

export function createLogger(options: CreateLoggerOptions): Logger {
  const loggerOptions: LoggerOptions = {
    name: options.serviceName,
    level: options.level,
    base: {
      service: options.serviceName,
      environment: options.environment,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: REDACTED_PATHS,
      remove: true,
    },
  };

  const targets: TransportTargetOptions[] = [];

  if (options.environment === "development") {
    targets.push({
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:standard",
        ignore: "pid,hostname",
      },
    });
  } else {
    targets.push({
      target: "pino/file",
      options: {
        destination: 1,
      },
    });
  }

  if (options.logToFile) {
    targets.push(
      {
        target: "pino-roll",
        level: options.level,
        options: {
          file: path.join(options.logDirectory, "application.log"),
          frequency: "daily",
          size: "10m",
          mkdir: true,
          limit: {
            count: 7,
          },
        },
      },
      {
        target: "pino-roll",
        level: "error",
        options: {
          file: path.join(options.logDirectory, "error.log"),
          frequency: "daily",
          size: "10m",
          mkdir: true,
          limit: {
            count: 30,
          },
        },
      },
    );
  }

  if (targets.length === 0) {
    return pino(loggerOptions);
  }

  const transport = pino.transport({ targets });
  return pino(loggerOptions, transport);
}
