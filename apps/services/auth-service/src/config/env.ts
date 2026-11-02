import {
  commonEnvSchema,
  loadEnvironmentFiles,
  parseEnvironment,
  resolveLogDirectory,
} from "@microservice-scapfold/config";
import { z } from "zod";

export const serviceName = "auth-service";

loadEnvironmentFiles();

const authEnvSchema = commonEnvSchema.extend({
  PORT: z.coerce.number().int().min(1).max(65535).default(4001),
});

const parsedEnvironment = parseEnvironment(authEnvSchema);

export const env = {
  ...parsedEnvironment,
  serviceName,
  logToFile: parsedEnvironment.LOG_TO_FILE === "true",
  logDirectory: resolveLogDirectory(serviceName, parsedEnvironment.LOG_DIRECTORY),
  corsOrigins: parsedEnvironment.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
};

export type AuthEnvironment = typeof env;
