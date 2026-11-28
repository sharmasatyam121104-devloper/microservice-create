import { z } from "zod";

export const logLevelSchema = z.enum([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

export const nodeEnvironmentSchema = z.enum(["development", "test", "production"]);

export const commonEnvSchema = z.object({
  NODE_ENV: nodeEnvironmentSchema.default("development"),
  LOG_LEVEL: logLevelSchema.default("info"),
  LOG_TO_FILE: z.enum(["true", "false"]).default("false"),
  LOG_DIRECTORY: z.string().min(1).default("logs"),
  CORS_ORIGINS: z.string().min(1).default("*"),
  REQUEST_BODY_LIMIT: z.string().min(1).default("1mb"),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
});

export type CommonEnvironment = z.infer<typeof commonEnvSchema>;
export type LogLevel = z.infer<typeof logLevelSchema>;
export type NodeEnvironment = z.infer<typeof nodeEnvironmentSchema>;

export class EnvironmentValidationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "EnvironmentValidationError";
  }
}

export function parseEnvironment<TSchema extends z.ZodType>(
  schema: TSchema,
  source: NodeJS.ProcessEnv = process.env,
): z.infer<TSchema> {
  const result = schema.safeParse(source);

  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const location = issue.path.length > 0 ? issue.path.join(".") : "environment";
      return `${location}: ${issue.message}`;
    });

    throw new EnvironmentValidationError(
      `Invalid environment configuration. ${problems.join("; ")}`,
    );
  }

  return result.data;
}
