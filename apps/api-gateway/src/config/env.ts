import {
  commonEnvSchema,
  EnvironmentValidationError,
  getRoutedServices,
  loadEnvironmentFiles,
  loadServiceRegistry,
  parseByteSize,
  parseEnvironment,
  resolveLogDirectory,
} from "@microservice-scapfold/config";
import { z } from "zod";

export const serviceName = "api-gateway";

loadEnvironmentFiles();

const registry = loadServiceRegistry();
const gatewayService = registry.services.find((service) => service.type === "gateway");

if (!gatewayService) {
  throw new EnvironmentValidationError("The service registry does not contain a gateway.");
}

const gatewayEnvSchema = commonEnvSchema.extend({
  PORT: z.coerce.number().int().min(1).max(65535).default(gatewayService.port),
  PROXY_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  TRUST_PROXY: z.enum(["true", "false"]).default("false"),
});

const parsedEnvironment = parseEnvironment(gatewayEnvSchema);

function resolveServiceTarget(envKey: string, port: number): string {
  const configuredUrl = process.env[envKey]?.trim();

  if (!configuredUrl) {
    return `http://127.0.0.1:${port}`;
  }

  const result = z.url().safeParse(configuredUrl);

  if (!result.success) {
    throw new EnvironmentValidationError(`Invalid ${envKey}: expected an absolute URL.`);
  }

  return result.data;
}

export const env = {
  ...parsedEnvironment,
  serviceName,
  logToFile: parsedEnvironment.LOG_TO_FILE === "true",
  logDirectory: resolveLogDirectory(serviceName, parsedEnvironment.LOG_DIRECTORY),
  corsOrigins: parsedEnvironment.CORS_ORIGINS.split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0),
  bodyLimitBytes: parseByteSize(parsedEnvironment.REQUEST_BODY_LIMIT),
  trustProxy: parsedEnvironment.TRUST_PROXY === "true",
  serviceRoutes: getRoutedServices(registry).map((service) => ({
    name: service.name,
    pathPrefix: service.routePrefix,
    target: resolveServiceTarget(service.envKey, service.port),
  })),
};

export type GatewayEnvironment = typeof env;
