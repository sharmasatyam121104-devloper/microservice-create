# Logging Guide

All services use Pino through the shared `@microservice-scapfold/logger` package. Logging is structured, includes service metadata, redacts sensitive headers, and supports rotating files for local development.

## Behavior by environment

| Environment   | Console output                                     | File output                       |
| ------------- | -------------------------------------------------- | --------------------------------- |
| `development` | Human-readable and colorized through `pino-pretty` | Optional, when `LOG_TO_FILE=true` |
| `test`        | JSON on standard output                            | Optional, when `LOG_TO_FILE=true` |
| `production`  | JSON on standard output                            | Optional, when `LOG_TO_FILE=true` |

JSON logs are the right default for containers and log collectors. File logging is useful for local debugging when you want logs on disk.

## Configuration

| Variable        | Default       | Effect                                                         |
| --------------- | ------------- | -------------------------------------------------------------- |
| `NODE_ENV`      | `development` | Selects pretty or JSON console output.                         |
| `LOG_LEVEL`     | `info`        | Minimum level written. Use `debug` locally.                    |
| `LOG_TO_FILE`   | `false`       | Adds rotating file targets. Must be exactly `true` or `false`. |
| `LOG_DIRECTORY` | `logs`        | Base directory. The service name is appended automatically.    |

The final directory is resolved from the workspace root:

```text
<workspace-root>/<LOG_DIRECTORY>/<service-name>/
```

For example, with the defaults, the user service writes to `logs/user-service/`.

## Log files and rotation

When `LOG_TO_FILE=true`, each service writes:

- An application log containing all messages at or above `LOG_LEVEL`.
- An error log containing messages at `error` or above.

pino-roll appends a rotation number and keeps the extension last. Expect names such as:

```text
logs/user-service/application.1.log
logs/user-service/error.1.log
```

Rotation happens daily or when a file reaches 10 MB:

- Application logs retain up to 7 rotated files.
- Error logs retain up to 30 rotated files.

The `logs/` directory is ignored by Git except for `logs/.gitkeep`.

File logging uses Pino transport workers. Allow a moment for buffered messages to flush during shutdown. The services log shutdown events before exiting.

## What a log record contains

Base fields:

```json
{
  "level": 30,
  "time": "2026-01-01T00:00:00.000Z",
  "service": "user-service",
  "environment": "production",
  "name": "user-service",
  "msg": "User service started",
  "port": 4002
}
```

HTTP logs add:

- `requestId`
- `correlationId`
- `request.method`
- `request.url`
- `request.remoteAddress`
- `response.statusCode`
- `durationMs`

The HTTP logger uses these levels:

- `error` for server errors and responses with status 500 or higher.
- `warn` for responses with status 400 to 499.
- `info` for successful responses.

## Request and correlation IDs

Every service runs request ID middleware before logging.

- `x-request-id` identifies one request.
- `x-correlation-id` identifies a workflow spanning multiple requests.
- If a client supplies a valid value, it is preserved.
- Values must match `[a-zA-Z0-9._:-]{1,128}`. Invalid values are replaced.
- If no correlation ID is supplied, it defaults to the request ID.
- Both IDs are returned in response headers.

The gateway forwards both IDs to downstream services and adds `x-forwarded-by: api-gateway`. This lets you follow one request across logs.

To follow a request:

```powershell
Invoke-RestMethod -Uri http://localhost:4000/api/v1/users -Headers @{ "x-request-id" = "demo-request-1" }
```

Then search the logs for `demo-request-1`.

## Redaction

The logger removes these fields:

- `authorization`
- `cookie`
- `set-cookie`

Both request-style and response-style paths are covered for the standard Pino shapes.

Redaction is a safety net, not permission to log secrets. Do not put passwords, tokens, API keys, full credit card numbers, or unnecessary personal data in log messages or context objects.

## Writing logs in application code

Create one logger per process in `createApp()` and pass it to code that needs it. Avoid creating a new logger in every module.

```ts
import type { Logger } from "@microservice-scapfold/logger";

export function createUser(logger: Logger, input: CreateUserInput): Promise<UserResponse> {
  logger.info({ emailDomain: input.email.split("@")[1] }, "Creating user");
  // ...
}
```

Child loggers add stable context:

```ts
const userLogger = logger.child({ module: "user" });
userLogger.info({ userId }, "User loaded");
```

Use structured fields instead of string concatenation:

```ts
logger.info({ userId, durationMs }, "User lookup completed");
```

Log errors with the `err` key so Pino serializes the stack:

```ts
try {
  await doWork();
} catch (error) {
  logger.error({ err: error, requestId }, "Work failed");
  throw error;
}
```

## Level guidance

| Level    | Use for                                                                       |
| -------- | ----------------------------------------------------------------------------- |
| `fatal`  | The process cannot continue, such as a failed startup or uncaught exception.  |
| `error`  | A request or operation failed and needs attention.                            |
| `warn`   | Expected rejection, degraded dependency, or suspicious input.                 |
| `info`   | Lifecycle events and important business actions.                              |
| `debug`  | Diagnostic detail for local development.                                      |
| `trace`  | Very noisy diagnostic detail. Avoid in production unless temporarily enabled. |
| `silent` | Disable logging. Rarely useful.                                               |

## Docker behavior

The Compose stack sets:

```yaml
NODE_ENV: production
LOG_LEVEL: info
LOG_TO_FILE: "false"
```

Use `docker compose logs` to read output. Container filesystems are ephemeral, so file logs are disabled by default. If you enable them, mount a persistent volume for `/app/logs` and set up rotation and retention outside the container as well.

## Troubleshooting

**No files are created**

Confirm `LOG_TO_FILE=true` in the root `.env` and that the service was restarted. Check that the process can write to the workspace `logs` directory.

**Logs are JSON in development**

`NODE_ENV` is probably `test` or `production`. Pretty output is only used for `development`.

**Logs are missing request IDs**

Confirm the request ID middleware is registered before the HTTP logger. In this project it is the first middleware in every app.

**Logs stop during shutdown**

Pino transports are asynchronous. The services log shutdown events and exit after the HTTP server and database connections close. If you add a new shutdown step, keep it inside the existing shutdown sequence instead of calling `process.exit()` early.

**Log files grow quickly**

Lower `LOG_LEVEL`, reduce debug logging, and check that rotation settings still match your needs. In containers, prefer stdout plus a platform log driver.
