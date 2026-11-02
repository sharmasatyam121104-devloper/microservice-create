# microservice-scapfold

A beginner-friendly microservices foundation built with Node.js, TypeScript, Express, and MongoDB. It uses npm workspaces, ESM, strict TypeScript, shared packages, structured logging, tests, and Docker Compose.

This repository is a **foundation**, not a finished business application. The example endpoints are intentionally small so you can focus on learning the architecture and then add your own modules.

## What is included

- `api-gateway` as the only public HTTP entry point.
- `auth-service`, `user-service`, `example-service`, and the generated `notification-service`.
- `service-registry.json` as the source of truth for ports, routes, databases, gateway targets, and Compose registration.
- `npm run generate:service` to add a working service, gateway route, Compose entry, scripts, tests, and docs in one command.
- MongoDB with one database per data-owning service.
- Shared packages for logging, errors, configuration, and common types.
- Zod environment and request validation.
- Pino structured logging with request IDs and optional rotating file logs.
- Helmet, CORS, rate limiting, body size limits, and graceful shutdown.
- Vitest and Supertest tests that do not need a live MongoDB server.
- Multi-stage Dockerfiles and Docker Compose with health checks and a persistent MongoDB volume.
- Documentation for architecture, Docker, logging, environment variables, and adding services.

## Architecture at a glance

```text
Client
  |
  v
API Gateway :4000
  |-- /api/v1/auth/*         -> auth-service :4001
  |-- /api/v1/users/*        -> user-service :4002  -> MongoDB: microservice_scapfold_user
  |-- /api/v1/example/*      -> example-service :4003 -> MongoDB: microservice_scapfold_example
  `-- /api/v1/notification/* -> notification-service :4004 -> MongoDB: microservice_scapfold_notification
```

The gateway reads `service-registry.json` at startup, so generated services become routable without editing gateway source. The gateway contains no business logic and does not connect to MongoDB. Each service owns its data and is never allowed to query another service's collections directly. Services communicate through documented HTTP APIs.

## Prerequisites

- Node.js 22 LTS (verified with `22.17.0`). Node 22.15 or newer is required.
- npm 10 or newer (verified with `11.9.0`).
- MongoDB 8 locally, or Docker Desktop for the provided Compose setup.
- Git.

The project does not support pnpm, Yarn, or Bun. Use npm only.

## Quick start on Windows PowerShell

```powershell
# 1. Install every workspace dependency
npm run install:all

# 2. Create your local environment file
Copy-Item .env.example .env

# 3. Start MongoDB locally as a Windows service or local process

# 4. Start the gateway and all registered services in one terminal
npm run dev:all

# 5. Stop everything started by the project
npm run stop:all
```

On Linux or macOS, use `cp .env.example .env` instead of `Copy-Item`.

`dev:all` does not use Docker. If you prefer to run only MongoDB with Docker, use `docker compose up -d mongo` as an optional separate command. Docker Desktop is not required for the Node.js development stack.

Open these URLs:

- Gateway health: `http://localhost:4000/health`
- Gateway readiness: `http://localhost:4000/ready`
- Auth status: `http://localhost:4000/api/v1/auth/status`
- Users: `http://localhost:4000/api/v1/users`
- Example items: `http://localhost:4000/api/v1/example/items`
- Notification items: `http://localhost:4000/api/v1/notification/items`

Create a user through the gateway:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/v1/users `
  -ContentType "application/json" `
  -Body '{"email":"ada@example.com","name":"Ada Lovelace"}'
```

Create an example item:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/v1/example/items `
  -ContentType "application/json" `
  -Body '{"title":"First item","description":"Created through the gateway"}'
```

## Services and ports

| Service              | Host port         | Database                             | Notes                                       |
| -------------------- | ----------------- | ------------------------------------ | ------------------------------------------- |
| api-gateway          | 4000              | none                                 | Public entry point, rate limiting, proxying |
| auth-service         | 4001              | none yet                             | Working foundation and status endpoint      |
| user-service         | 4002              | `microservice_scapfold_user`         | Users CRUD example                          |
| example-service      | 4003              | `microservice_scapfold_example`      | Example items CRUD example                  |
| notification-service | 4004              | `microservice_scapfold_notification` | Generated starter service                   |
| mongo                | 27017 in dev only | shared server                        | Separate databases per service              |

In Docker Compose, only the gateway is exposed by default. The development override also exposes MongoDB and the internal services for direct debugging.

## Folder structure

```text
project-root/
|-- apps/
|   |-- api-gateway/
|   `-- services/
|       |-- auth-service/
|       |-- user-service/
|       |-- example-service/
|       `-- notification-service/
|-- packages/
|   |-- config/
|   |-- errors/
|   |-- logger/
|   `-- shared-types/
|-- scripts/
|   |-- templates/service/
|   `-- generate-service.ts
|-- docs/
|-- logs/
|-- service-registry.json
|-- docker-compose.yml
|-- docker-compose.dev.yml
|-- package.json
|-- package-lock.json
|-- tsconfig.json
`-- README.md
```

Every service has its own `package.json`, `tsconfig.json`, `Dockerfile`, `.dockerignore`, source folder, tests, and README.

## Standard service structure

```text
service-name/
|-- src/
|   |-- config/
|   |   |-- env.ts
|   |   `-- database.ts        # only for services that own data
|   |-- modules/
|   |   `-- example/
|   |       |-- example.routes.ts
|   |       |-- example.controller.ts
|   |       |-- example.service.ts
|   |       |-- example.repository.ts
|   |       |-- example.model.ts
|   |       |-- example.schema.ts
|   |       `-- example.types.ts
|   |-- middleware/
|   |-- routes/
|   |-- app.ts
|   `-- server.ts
|-- tests/
|-- Dockerfile
|-- .dockerignore
|-- package.json
|-- tsconfig.json
`-- README.md
```

`app.ts` builds the Express application. `server.ts` owns process concerns: connecting to MongoDB, listening on a port, and graceful shutdown.

## Commands

| Command                              | Purpose                                                   |
| ------------------------------------ | --------------------------------------------------------- |
| `npm run install:all`                | Install dependencies for root, all services, and packages |
| `npm run dev`                        | Alias for `npm run dev:all`                               |
| `npm run dev:all`                    | Build shared packages and run all registered services     |
| `npm run stop:all`                   | Gracefully stop the project-managed development stack     |
| `npm run build`                      | Alias for `npm run build:all`                             |
| `npm run build:all`                  | Build all workspaces                                      |
| `npm run test`                       | Alias for `npm run test:all`                              |
| `npm run test:all`                   | Build packages and run all workspace tests                |
| `npm run typecheck`                  | Alias for `npm run typecheck:all`                         |
| `npm run typecheck:all`              | Build packages and typecheck all workspaces               |
| `npm run uninstall:all`              | Remove all project `node_modules` directories             |
| `npm run dev:gateway`                | Run only the API Gateway                                  |
| `npm run dev:auth`                   | Run only auth-service                                     |
| `npm run dev:user`                   | Run only user-service                                     |
| `npm run dev:example`                | Run only example-service                                  |
| `npm run dev:notification`           | Run only notification-service                             |
| `npm run generate:service -- <name>` | Generate and register a service                           |
| `npm run lint`                       | Run ESLint over the repository                            |
| `npm run format`                     | Format files with Prettier                                |
| `npm run format:check`               | Check formatting without writing files                    |
| `npm run health`                     | Check gateway and all registered services                 |
| `npm run docker:up`                  | Build and start the production-style Compose stack        |
| `npm run docker:dev`                 | Start the development Compose stack                       |
| `npm run docker:down`                | Stop Compose containers                                   |
| `npm run docker:logs`                | Follow Compose logs                                       |
| `npm run docker:config`              | Validate the Compose configuration                        |

`npm run dev:all` builds shared packages once and discovers services from `service-registry.json`. Newly generated services are added to npm workspaces automatically and will appear in `dev:all`, `build:all`, `test:all`, and `typecheck:all` without editing these commands. `npm run dev:all` does not use Docker; Docker commands remain separate for containerized use. If you change a shared package, restart `npm run dev:all` so services pick up the new build.

## Dependency cleanup

Remove every dependency directory in the project:

```powershell
npm run uninstall:all
```

The command lists each `node_modules` directory and asks for confirmation. It never removes source files, manifests, lockfiles, `.env` files, Docker files, or data. To skip the prompt intentionally, use:

```powershell
$env:UNINSTALL_ALL_YES=1; npm run uninstall:all
```

Restore dependencies with `npm run install:all`. Both commands are safe to rerun.

## Docker Compose

Production-style stack:

```powershell
npm run docker:up
```

Development stack with MongoDB and internal service ports exposed:

```powershell
npm run docker:dev
```

Stop the stack:

```powershell
npm run docker:down
```

Remove containers and the MongoDB volume (this deletes local data):

```powershell
docker compose down --volumes
```

Read [docs/docker-guide.md](docs/docker-guide.md) for details.

## Host localhost versus container localhost

This distinction causes many local development problems.

- When you run Node directly on your computer, `localhost` and `127.0.0.1` mean your computer. The gateway defaults to the host ports recorded in `service-registry.json`, currently `4001`, `4002`, `4003`, and `4004`.
- When a service runs inside a container, `localhost` means **that container only**. Containers must use Compose service names, such as `http://auth-service:4001` and `mongodb://mongo:27017/...`.
- Ports published in Compose (`4000:4000`) are available on your host at `localhost:4000`, but other containers should still use the service name.

The base `docker-compose.yml` sets the correct container-to-container URLs. The root `.env` sets host URLs for direct Node development.

## Environment variables

The root `.env` holds shared local development settings. A service-level `.env` can override values for one service. Environment variables set by Docker Compose take precedence inside containers.

See [docs/environment-variables.md](docs/environment-variables.md) for the full list and security notes.

Never commit `.env` files, credentials, or production secrets.

## Logging

Logs use Pino through `@microservice-scapfold/logger`.

- Development: human-readable console output with `pino-pretty`.
- Production: JSON logs on standard output for container log collection.
- Optional local file logs: set `LOG_TO_FILE=true`.
- File logs are written to `logs/<service-name>/` as rotated files such as `application.1.log` and `error.1.log`.
- Files rotate daily or at 10 MB, with bounded retention.
- Request and correlation IDs are added to responses and propagated through the gateway.
- Authorization and cookie headers are redacted.

Inside Docker, keep `LOG_TO_FILE=false` and collect standard output with your platform's log driver. Do not assume container filesystem logs persist.

See [docs/logging-guide.md](docs/logging-guide.md).

## Adding another microservice

Generate a database-backed service from the repository root:

```powershell
npm run generate:service -- billing
```

The command creates `apps/services/billing-service`, allocates the next free port from `service-registry.json`, adds the gateway route, updates both Compose files, updates root scripts and environment examples, refreshes every Dockerfile workspace manifest, installs the workspace, and runs the new service's typecheck, build, and tests.

Useful options:

```powershell
npm run generate:service -- billing --port 3005
npm run generate:service -- audit --no-database
npm run generate:service -- billing --dry-run
```

`--dry-run` validates the plan without changing files. On npm 11, option flags may produce npm config warnings; the command still receives them. You can also bypass npm argument parsing with `npm run generate:service -- billing -- --dry-run`.

The generated `src/modules/example` module is a working CRUD starting point. Rename or replace it after the first successful run. Read [docs/adding-a-service.md](docs/adding-a-service.md) for generator details, module customization, and the manual fallback checklist.

## Dependency and runtime versions

Verified with the npm registry when this foundation was created:

- Node.js `22.17.0` (Node 22 LTS line). Docker images use `node:22-alpine`.
- npm `11.9.0`.
- TypeScript `5.9.3`. The latest TypeScript 7 release is intentionally not used because `typescript-eslint` 8.72.1 supports TypeScript `<6.1.0`.
- Express `5.3.0`.
- Mongoose `9.11.4`.
- Zod `4.6.7`.
- Pino `10.4.0`, pino-http `11.0.0`, pino-roll `4.0.0`.
- http-proxy-middleware `4.2.1` (requires Node 22.15 or newer).
- Vitest `5.0.5`, Supertest `7.3.1`.
- ESLint `10.14.0`, typescript-eslint `8.72.1`, Prettier `3.9.10`.

All versions are pinned in `package.json` and recorded in `package-lock.json`. Use `npm ci` for reproducible installs.

## Known limitations

- `npm audit` reports 12 moderate vulnerabilities in the development toolchain (`minimatch` through ESLint). They do not ship in the runtime images because dev dependencies are excluded with `npm ci --omit=dev`. `npm audit fix --force` proposes an invalid downgrade of ESLint, so it was not applied.
- The auth service is a foundation only. It does not implement registration, login, password hashing, JWT handling, sessions, or multi-factor authentication.
- The local MongoDB container has no authentication and is intended only for local development.
- This is not production-ready. See the production hardening checklist below.

## Production hardening still required

Before deploying to production:

1. Use a managed MongoDB deployment or a hardened self-hosted cluster with authentication, TLS, backups, and least-privilege users.
2. Store secrets in a secret manager, not in `.env` files or images.
3. Put the gateway behind a trusted reverse proxy or load balancer with TLS and configure `TRUST_PROXY` correctly.
4. Replace the permissive local CORS settings with explicit allowed origins.
5. Implement authentication and authorization in the auth service and protect service-to-service calls.
6. Add network policies or private networking so internal services and MongoDB are not publicly reachable.
7. Configure centralized log collection, alerting, metrics, and tracing.
8. Add rate limits and request quotas appropriate for each client and endpoint.
9. Add dependency scanning, image scanning, and a patched base image update process.
10. Add backup and restore tests for every database.
11. Review MongoDB indexes and query performance under realistic load.
12. Add CI checks for install, typecheck, lint, test, build, and container scanning.

## Troubleshooting

**`npm run dev:all` exits because MongoDB is not reachable**

Start MongoDB first:

```powershell
docker compose up -d mongo
```

Start MongoDB locally, or optionally run only MongoDB in Docker with `docker compose up -d mongo`. Then run `npm run dev:all` again. The data services retry the connection and log each attempt.

**Docker says the pipe or daemon cannot be found**

Start Docker Desktop and wait until the engine is running. `docker --version` can succeed even when the daemon is stopped.

**A port is already in use**

Run `npm run stop:all` to clear a previous project stack, or stop the unrelated process using that port. `npm run dev:all` reports the service name and port before starting. If you change a service port, update `service-registry.json` and its `.env`/Compose settings together.

**The gateway returns 502 or 504**

The downstream service is down or timed out. Check `npm run dev:all` output or `docker compose logs`. Use `/ready` on the gateway to see dependency status.

**Logs are not appearing in files**

Set `LOG_TO_FILE=true` in the root `.env`. Check that the process can write to the repository `logs` directory.

**Changes to a shared package are not visible**

Stop and restart `npm run dev:all`. Shared packages are built before the services start.
