import {
  commonEnvSchema,
  loadEnvironmentFiles,
  parseEnvironment,
  resolveLogDirectory,
} from "@microservice-scapfold/config";
import { z } from "zod";

export const serviceName = "notification-service";

loadEnvironmentFiles();

const notificationEnvSchema = commonEnvSchema.extend({
  PORT: z.coerce.number().int().min(1).max(65535).default(4004),
  MONGODB_URI: z
    .string()
    .min(1)
    .default("mongodb://127.0.0.1:27017/microservice_scapfold_notification"),
  MONGODB_CONNECT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  MONGODB_MAX_RETRIES: z.coerce.number().int().min(0).default(5),
});

const parsedEnvironment = parseEnvironment(notificationEnvSchema);

export const env = {
  ...parsedEnvironment,
  serviceName,
  logToFile: parsedEnvironment.LOG_TO_FILE === "true",
  logDirectory: resolveLogDirectory(serviceName, parsedEnvironment.LOG_DIRECTORY),
  corsOrigins: parsedEnvironment.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
};

export type NotificationEnvironment = typeof env;
