# microservice-create

CLI and framework repository for scaffolding and managing TypeScript microservices projects.

`microservice-create` (published as the npm package of the same name) creates a complete, working microservices workspace — API gateway, shared packages, build tooling, tests, and Docker files — and then keeps managing it: generating services, running the development stack, validating the workspace, and more.

This repository is the development home of that package. It contains the CLI source, the shared framework packages, the project and service templates, and everything needed to develop, build, test, and publish them.

## Quick Start

```powershell
npx microservice-create create my-app
cd my-app
npm install
npm run dev:all
```

Already inside the folder you want to use? Run `npx microservice-create create .`. The dot means "scaffold here": the current folder name becomes the project name, invalid names are normalized to lowercase-with-hyphens, and the prompt shows `Project name [my-app-2]:`. Pressing Enter accepts it. Success output starts with `npm run dev:all`; there is no useless `cd .`.

During `create`, after the interactive project prompts, the CLI asks which DB the first service will use, then asks only for that DB URL plus `REDIS_URL`, and writes them into `.env`. Press Enter to accept the localhost default.

```text
[INFO] Which database will your first service use?
[INFO] 1) MongoDB (Mongoose)
[INFO] 2) PostgreSQL (Prisma)
[INFO] Select database (1/2) [1]: 1
[INFO] MONGODB_URI example: mongodb+srv://user:pass@cluster0.xxx.mongodb.net/mydb
[INFO] Enter MONGODB_URI (Enter for default):
[INFO] REDIS_URL example: redis://default:pass@host:6379
[INFO] Enter REDIS_URL (Enter for default):
[OK] MongoDB connected (mongodb+srv://user:****@cluster0...)
[OK] Redis connected (redis://default:****@host:6379)
```

Atlas / Neon / Upstash URL: paste the provider connection string at the prompt (or pass flags). The value is saved to `.env`; `.env.example` keeps placeholders only.

Non-interactive flags:

```powershell
npx microservice-create create my-app --yes --skip-env-prompt
npx microservice-create create my-app --yes --mongodb-uri "mongodb+srv://user:pass@cluster.mongodb.net/mydb" --database-url "postgresql://user:pass@host:5432/mydb" --redis-url "redis://default:pass@host:6379"
```

`create` writes a root `.env` with a random `JWT_SECRET`; `.env.example` keeps a development-only placeholder.

## Service Database and Redis Guide

Every generated service gets a database and Redis. Interactive runs ask:

```text
Which database do you want?
1. MongoDB (Mongoose)
2. PostgreSQL (Prisma)
```

For scripts, choose explicitly with `--db`:

```powershell
npx microservice-create generate service products --db mongodb
npx microservice-create generate service orders --db prisma
npx microservice-create generate service auth --db prisma
```

During `generate service ...`, the CLI asks only for the selected DB URL and `REDIS_URL` (examples shown). If the root `.env` already has the URL, it reuses it and prints `[OK] Existing REDIS_URL reused from root .env` (press Enter to reuse, or type a new URL to replace). URLs are validated (`mongodb://`/`mongodb+srv://`, `postgresql://`/`postgres://`, `redis://`/`rediss://`) and checked with a short connection probe; failures warn but do not stop generation. Flags: `--mongodb-uri`, `--database-url`, `--redis-url`, `--skip-env-prompt`.

MongoDB uses `MONGODB_URI` with Mongoose. Prisma uses `DATABASE_URL` with `prisma/schema.prisma`. Normal services ship an empty router, blank controller and service starters, and a basic model starter (Mongoose model for MongoDB, Prisma model in `prisma/schema.prisma` for PostgreSQL) for you to fill in; they get `GET /health`, `GET /ready`, DB/Redis/cache helpers, and no auth code. Only `generate service auth` uses the auth template with bcrypt, JWT access/refresh tokens, httpOnly cookies, and `/api/v1/auth/register`, `/login`, `/refresh`, and `/logout`. The generated service `.env` holds DB and Redis settings; the root `.env` keeps the random `JWT_SECRET`.

Redis is compulsory. Each service installs `redis`, creates `src/lib/redis.ts` and `src/lib/cache.ts`, writes `REDIS_URL="redis://localhost:6379"`, connects the database first and Redis second, and refuses to start if Redis is unavailable:

```text
[ERROR] Redis connection failed, server will not start. Please run Redis on localhost:6379
```

A service's `GET /health` returns `database`, `redis`, and `status`; the gateway `GET /health` reports gateway status and `GET /ready` checks every registered service. `docker-compose.yml` includes `mongo`, `postgres`, and `redis:7`.

### Prisma checklist (short)

Generation runs `prisma generate` automatically and tries `prisma db push`. The CLI prints a colorful checklist and a yellow `CREATE DATABASE` hint if the database is missing.

```powershell
docker ps
docker inspect my-postgres | Select-String POSTGRES_PASSWORD
docker exec -it my-postgres psql -U postgres -c "CREATE DATABASE microservice_create_orders;"
npx prisma db push --schema=apps/services/orders-service/prisma/schema.prisma
npx prisma generate --schema=apps/services/orders-service/prisma/schema.prisma
```

If Docker maps `0.0.0.0:5433->5432`, use `5433` in `DATABASE_URL`, not `5432`. Use the same password the container reports.

### URL table on every dev start

`npm run dev:all` and `npm run dev:auth` print this table every time dev starts:

```text
[OK] Services Running
  Gateway:      http://localhost:4000
  Auth Service: http://localhost:4004

[TEST] Test URLs - Copy and test
  Register:  POST http://localhost:4000/api/v1/auth/register
  Login:     POST http://localhost:4000/api/v1/auth/login
  Health:    GET  http://localhost:4000/health
  Auth Health: GET http://localhost:4004/health
```

With `npm run dev:auth` only, the CLI warns: "Gateway is NOT running. Test on http://localhost:4004, not 4000".

## What is included

- The `microservice-create` CLI: `create`, `generate`, `list`, `info`, `dev`, `stop`, `status`, `build`, `test`, `validate`, `doctor`, plus a plugin system.
- Project templates that turn `microservice-create create` into a full npm-workspaces monorepo.
- Service templates that turn `microservice-create generate` into a scaffolded, tested, Dockerized service with a gateway route.
- Shared framework packages:

| Package                             | Purpose                                                             |
| ----------------------------------- | ------------------------------------------------------------------- |
| `@microservice-create/config`       | Environment loading, validation, byte-size parsing, workspace paths |
| `@microservice-create/errors`       | Error classes, normalization, Express error middleware              |
| `@microservice-create/logger`       | Pino logger factory, HTTP logger, redaction, file rotation          |
| `@microservice-create/shared-types` | Common response, health, and readiness types                        |
| `@microservice-create/database`     | MongoDB, PostgreSQL, and MySQL adapters with connect retries        |
| `@microservice-create/http-client`  | HTTP client with retries, timeouts, and a circuit breaker           |
| `@microservice-create/messaging`    | RabbitMQ publisher/subscriber with a JSON envelope                  |
| `@microservice-create/security`     | Rate limiter and body size limit middlewares                        |
| `@microservice-create/telemetry`    | Opt-in OpenTelemetry tracing (disabled by default)                  |

- A reference API gateway (`apps/api-gateway`) that every created project receives.
- A single-page documentation site at [`docs/index.html`](https://github.com/sharmasatyam121104-devloper/microservice-create/blob/main/docs/index.html) covering Quick Start, CLI commands, auth, architecture, folder structure, and FAQ.

## Repository structure

```text
microservice-create/
  packages/
    cli/                 # microservice-create: source, tests, templates/, scaffold/
    config/              # @microservice-create/config (bundled inside the CLI package)
    database/            # shared framework packages (consumed from source
    errors/              #   by created projects, private to this repo)
    http-client/
    logger/
    messaging/
    security/
    shared-types/
    telemetry/
  apps/
    api-gateway/         # reference gateway, shipped inside every created project
  scripts/               # dev/stop/health/scaffold helpers, shipped in projects
  docs/                  # framework documentation
  templates live in packages/cli/templates/
  scaffold copy lives in packages/cli/scaffold/ (generated, gitignored)
```

Created projects are built from two sources: the **scaffold** (a packaged copy of `scripts/`, `packages/`, `apps/api-gateway`, and the root config files) and **templates** (`packages/cli/templates/project` for root files, `templates/service` for generated services).

## Prerequisites

- Node.js 22 LTS (`>=22.15.0`; verified with `22.17.0`; see `.nvmrc`). Node 20 LTS is not supported: `vitest@5`, `@opentelemetry/*@3`, `concurrently@10`, and `http-proxy-middleware@4` require Node 22 or newer.
- npm 10 or newer (verified with `11.9.0`).
- Git.

New projects pin the `eslint` → `file-entry-cache` → `flat-cache` → `cacheable` chain with `overrides` so a fresh install keeps `hookified@1.15.1`/`2.2.0` instead of pulling `hookified@3.3.0`, which requires Node `>=22.18.0`.

Every generated service needs its own database (MongoDB with Mongoose or PostgreSQL with Prisma) and Redis; start whichever services you generate. Docker is optional for local development.

## Development

```powershell
# 1. Install every workspace dependency
npm run install:all

# 2. Build all packages and apps
npm run build

# 3. Run the full test suite (every workspace)
npm test

# 4. Static checks
npm run typecheck
npm run lint
npm run format:check

# 5. Run the CLI from source
npm run msc -- --help

# 6. Rebuild the scaffold shipped inside the package
npm run build:scaffold
```

Other useful commands: `npm run doctor` (workspace health), `npm run validate` (lint + format + typecheck), `npm run dev:gateway` (run only the reference gateway), `npm run health` (probe running endpoints).

### How the CLI resolves files

Inside this repository, `microservice-create create` copies directly from the workspace checkout. In an installed npm package it copies from the packaged `packages/cli/scaffold/` directory, which is produced by `npm run build:scaffold`. Both paths are covered by tests in `packages/cli/tests/`.

## Publishing

`microservice-create` ships `dist`, `templates`, and `scaffold` (see `files` in `packages/cli/package.json`). `@microservice-create/config` is bundled inside the CLI package, so only `microservice-create` is published.

During `prepack`, `scripts/prepare-cli-bundle.mjs` stages a real copy of `@microservice-create/config` (plus its runtime dependencies `dotenv` and `zod`) under `packages/cli/node_modules/@microservice-create/config`, and `bundledDependencies` includes that copy in the tarball. `postpack` removes the staged copy with `--clean`.

```powershell
# 1. Verify everything
npm run typecheck
npm run lint
npm test
npm run build:all
npm run build:scaffold

# 2. Inspect what will be uploaded (prepack refreshes the scaffold and stages bundled config)
npm pack --dry-run --workspace microservice-create

# 3. Publish the CLI only
npm publish --workspace microservice-create
```

`@microservice-create/config` is not published separately. The remaining framework packages are intentionally `private: true`; created projects consume them from source, never from the registry.

## CLI quick start

```powershell
# Create a project (interactive), or non-interactively:
npx microservice-create create my-project --yes

cd my-project
npm run install:all
npm run dev:all

# Generate a service with a gateway route, tests, and Docker files:
npm run generate:service -- billing --db mongodb

# Manage the stack:
npm run msc -- status
npm run msc -- stop
```

CLI plugins: drop a `microservice.plugins.json` into the project root (see the Architecture section of the docs site and `packages/cli/src/lib/plugins`).

## Documentation

The complete documentation site lives at [docs/index.html](https://github.com/sharmasatyam121104-devloper/microservice-create/blob/main/docs/index.html) — open it directly in a browser. It covers Quick Start, all CLI commands, the auth guide, gateway architecture, the generated folder tree and the FAQ.

## Known limitations

- `npm audit` reports moderate vulnerabilities in the development toolchain (through ESLint). They do not ship in runtime images because dev dependencies are excluded with `npm ci --omit=dev`. `npm audit fix --force` proposes an invalid downgrade of ESLint, so it was not applied.
- Generated services are a foundation only. The auth template covers registration, login, bcrypt hashing, JWT access/refresh tokens, and cookie handling; sessions and multi-factor authentication are still not included.
- The local MongoDB and PostgreSQL containers in generated projects use development-only settings and are intended only for local development.

## Production hardening still required

Before deploying generated projects to production:

1. Use a managed database deployment or a hardened self-hosted PostgreSQL/MongoDB with authentication, TLS, backups, and least-privilege users.
2. Store secrets in a secret manager, not in `.env` files or images.
3. Put the gateway behind a trusted reverse proxy or load balancer with TLS and configure `TRUST_PROXY` correctly.
4. Replace the permissive local CORS settings with explicit allowed origins.
5. Implement authentication and authorization in the auth service and protect service-to-service calls.
6. Add network policies or private networking so internal services and databases are not publicly reachable.
7. Configure centralized log collection, alerting, metrics, and tracing. The `@microservice-create/telemetry` package provides opt-in OpenTelemetry tracing (`initTelemetry`), but a collector and instrumentation wiring still have to be configured.
8. Tune the default per-service rate limits (`RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`) per client and endpoint, and add request quotas where needed.
9. Add dependency scanning, image scanning, and a patched base image update process.
10. Add backup and restore tests for every database.
11. Review database indexes and query performance under realistic load.
12. Add CI checks for install, typecheck, lint, test, build, and container scanning.

## Troubleshooting

**`npm run dev:all` exits because a database or Redis is not reachable**

Generated services require their database and Redis. Start MongoDB or PostgreSQL and Redis (or run `npm run docker:dev` inside the created project) before running the stack. The gateway itself does not need a database or Redis.

**A shared package change is not picked up by a running service**

`npm run dev:all` builds shared packages once. Restart it after changing anything under `packages/`.
