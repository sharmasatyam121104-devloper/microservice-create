# Environment Variables

Every service validates its environment at startup with Zod and fails fast with a readable error if a value is invalid. This document lists the supported variables and explains how configuration is loaded.

## Loading order

1. A root `.env` file is loaded from the workspace root.
2. A service-local `.env` file is loaded next and overrides root values.
3. Docker Compose `environment` values are already present in `process.env` and therefore override values loaded from files inside containers.

The search starts from the current working directory. npm workspace scripts run with the service directory as the working directory, so `npm run dev:user` loads `apps/services/user-service/.env`. If you start a built service from the repository root, the service-local `.env` is not discovered.

There is no `.env` committed to this repository. Copy the examples:

```powershell
Copy-Item .env.example .env
```

On Linux or macOS:

```bash
cp .env.example .env
```

A service-specific override is optional:

```powershell
Copy-Item apps/services/user-service/.env.example apps/services/user-service/.env
```

`.env` files are ignored by Git. `.env.example` files are committed. Never commit real credentials.

## Shared variables

These variables apply to every service. They are defined in `packages/config/src/env.ts`.

| Variable             | Type                                                         | Default       | Description                                                                                                     |
| -------------------- | ------------------------------------------------------------ | ------------- | --------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`           | `development`, `test`, `production`                          | `development` | Runtime environment. Use `production` for JSON logs and hidden internal error messages.                         |
| `LOG_LEVEL`          | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent` | `info`        | Pino log level. Use `debug` for local development.                                                              |
| `LOG_TO_FILE`        | `true`, `false`                                              | `false`       | Enables rotating file logs through pino-roll.                                                                   |
| `LOG_DIRECTORY`      | string                                                       | `logs`        | Base log directory. The service name is appended automatically. Relative paths resolve from the workspace root. |
| `CORS_ORIGINS`       | comma-separated string                                       | `*`           | Allowed CORS origins. Use explicit origins outside local development.                                           |
| `REQUEST_BODY_LIMIT` | byte size string                                             | `1mb`         | Maximum JSON body size. Accepts `b`, `kb`, `mb`, and `gb`, for example `512kb`.                                 |
| `REQUEST_TIMEOUT_MS` | positive integer                                             | `30000`       | HTTP request timeout. The headers timeout is this value plus 5000 ms.                                           |

The gateway parses `REQUEST_BODY_LIMIT` into bytes for its own guard and forwards a `413` with the standard error envelope. Data services pass the value to `express.json`.

## Gateway variables

| Variable                   | Type             | Default                 | Description                                                            |
| -------------------------- | ---------------- | ----------------------- | ---------------------------------------------------------------------- |
| `PORT`                     | port number      | `4000`                  | Public gateway port.                                                   |
| `AUTH_SERVICE_URL`         | URL              | `http://127.0.0.1:4001` | Auth service target for host development.                              |
| `USER_SERVICE_URL`         | URL              | `http://127.0.0.1:4002` | User service target for host development.                              |
| `EXAMPLE_SERVICE_URL`      | URL              | `http://127.0.0.1:4003` | Example service target for host development.                           |
| `NOTIFICATION_SERVICE_URL` | URL              | `http://127.0.0.1:4004` | Generated notification service target for host development.            |
| `PROXY_TIMEOUT_MS`         | positive integer | `10000`                 | Downstream proxy timeout. A timeout returns `504`.                     |
| `RATE_LIMIT_WINDOW_MS`     | positive integer | `60000`                 | Rate limit window in milliseconds.                                     |
| `RATE_LIMIT_MAX`           | positive integer | `100`                   | Maximum requests per IP per window on `/api`.                          |
| `TRUST_PROXY`              | `true`, `false`  | `false`                 | Set to `true` only when the gateway is behind a trusted reverse proxy. |

Gateway service URL variables are not hardcoded. Each routed entry in `service-registry.json` declares an `envKey`, and the gateway defaults that target to `http://127.0.0.1:<port>` when the variable is absent. The generator adds the new key to the root `.env.example` and to Compose. Existing keys from prior services remain compatible.

The gateway proxy targets must be reachable from the gateway process:

- Direct Node development on your host: `127.0.0.1` and the published service ports.
- Docker Compose: service names and internal container ports, such as `http://user-service:4002`.

## auth-service variables

| Variable         | Type        | Default | Description           |
| ---------------- | ----------- | ------- | --------------------- |
| `PORT`           | port number | `4001`  | Service port.         |
| Shared variables |             |         | See the shared table. |

The auth service has no database connection in this foundation.

## user-service variables

| Variable                     | Type                 | Default                                                | Description                                                                               |
| ---------------------------- | -------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `PORT`                       | port number          | `4002`                                                 | Service port.                                                                             |
| `MONGODB_URI`                | MongoDB URI          | `mongodb://127.0.0.1:27017/microservice_scapfold_user` | User database connection string.                                                          |
| `MONGODB_CONNECT_TIMEOUT_MS` | positive integer     | `5000`                                                 | Timeout for each connection attempt.                                                      |
| `MONGODB_MAX_RETRIES`        | non-negative integer | `5`                                                    | Number of retries after the first failed connection attempt. Set `0` to fail immediately. |
| Shared variables             |                      |                                                        | See the shared table.                                                                     |

## example-service variables

| Variable                     | Type                 | Default                                                   | Description                                                  |
| ---------------------------- | -------------------- | --------------------------------------------------------- | ------------------------------------------------------------ |
| `PORT`                       | port number          | `4003`                                                    | Service port.                                                |
| `MONGODB_URI`                | MongoDB URI          | `mongodb://127.0.0.1:27017/microservice_scapfold_example` | Example database connection string.                          |
| `MONGODB_CONNECT_TIMEOUT_MS` | positive integer     | `5000`                                                    | Timeout for each connection attempt.                         |
| `MONGODB_MAX_RETRIES`        | non-negative integer | `5`                                                       | Number of retries after the first failed connection attempt. |
| Shared variables             |                      |                                                           | See the shared table.                                        |

## notification-service variables

| Variable                     | Type                 | Default                                                        | Description                                                  |
| ---------------------------- | -------------------- | -------------------------------------------------------------- | ------------------------------------------------------------ |
| `PORT`                       | port number          | `4004`                                                         | Service port.                                                |
| `MONGODB_URI`                | MongoDB URI          | `mongodb://127.0.0.1:27017/microservice_scapfold_notification` | Notification database connection string.                     |
| `MONGODB_CONNECT_TIMEOUT_MS` | positive integer     | `5000`                                                         | Timeout for each connection attempt.                         |
| `MONGODB_MAX_RETRIES`        | non-negative integer | `5`                                                            | Number of retries after the first failed connection attempt. |
| Shared variables             |                      |                                                                | See the shared table.                                        |

Generated with `npm run generate:service -- notification`. A service generated with `--no-database` omits MongoDB variables and uses an in-memory example repository.

## Docker Compose variables

The base `docker-compose.yml` sets these values for containers:

| Service              | Variables                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------- |
| all services         | `NODE_ENV=production`, `LOG_LEVEL=info`, `LOG_TO_FILE=false`                                |
| auth-service         | `PORT=4001`                                                                                 |
| user-service         | `PORT=4002`, `MONGODB_URI=mongodb://mongo:27017/microservice_scapfold_user`                 |
| example-service      | `PORT=4003`, `MONGODB_URI=mongodb://mongo:27017/microservice_scapfold_example`              |
| notification-service | `PORT=4004`, `MONGODB_URI=mongodb://mongo:27017/microservice_scapfold_notification`         |
| api-gateway          | `PORT=4000`, service URLs using Compose service names, `CORS_ORIGINS=http://localhost:3000` |

Generated service blocks in `docker-compose.yml`, the gateway environment/dependency markers, and the development override are managed by `npm run generate:service` from `service-registry.json`. Do not hand-edit inside marker blocks; the next generation run rewrites them.

The development override `docker-compose.dev.yml` switches services to `NODE_ENV=development`, `LOG_LEVEL=debug`, exposes MongoDB and the internal service ports, and sets gateway CORS to `*`.

## Validation behavior

Configuration is parsed once at module load. If parsing fails, the process exits before accepting traffic. The error lists every failing field:

```text
Invalid environment configuration. PORT: Too big: expected number to be <=65535; NODE_ENV: Invalid option
```

Fix the value in `.env`, the service `.env`, or the Compose file, then restart.

## Security notes

- Keep secrets out of Git. Only `.env.example` files belong in the repository.
- Do not bake secrets into Docker images. Inject them at runtime through your platform's secret manager.
- The local MongoDB container has no authentication. Do not expose it to untrusted networks.
- Replace `CORS_ORIGINS=*` with explicit origins before production.
- Use a strong, dedicated MongoDB user with access limited to each service's database in production.
- `TRUST_PROXY=true` is safe only when every request actually passes through a trusted proxy. Otherwise clients can spoof forwarded headers.
