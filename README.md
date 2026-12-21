<h1 align="center">microservice-create</h1>

<p align="center">
  Create production-ready TypeScript microservices in one command.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/microservice-create"><img src="https://img.shields.io/npm/v/microservice-create.svg" alt="npm version" /></a>
  <a href="https://www.npmjs.com/package/microservice-create"><img src="https://img.shields.io/npm/dm/microservice-create.svg" alt="npm downloads" /></a>
  <a href="https://github.com/sharmasatyam121104-devloper/microservice-create/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/microservice-create.svg" alt="license MIT" /></a>
  <a href="https://nodejs.org/en/download"><img src="https://img.shields.io/node/v/microservice-create.svg" alt="Node.js version" /></a>
</p>

This repository is the development home of the `microservice-create` npm package. It contains the CLI source, project and service templates, shared framework packages, the reference API Gateway, tests, and the documentation site.

## Quick Start

```bash
npx microservice-create create my-app
cd my-app
npm install
npm run dev:all
```

`create` offers to install dependencies for you. Run `npm install` if you skip it or if the install fails.

The first run starts the API Gateway at `http://localhost:4000`. Add services with the commands in the **Add a service** section below.

## Features

| Feature                | What you get                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| API Gateway            | Public HTTP entry point on port `4000`. Routes `/api/v1/<service>` requests to the matching service.                                         |
| Auth service           | Ready-made register, login, refresh, and logout endpoints with JWT access and refresh tokens, httpOnly cookies, and bcrypt password hashing. |
| Per-service database   | Every service gets its own database name, connection setup, and environment values.                                                          |
| MongoDB or PostgreSQL  | Choose MongoDB with Mongoose (`--db mongodb`) or PostgreSQL with Prisma (`--db prisma`).                                                     |
| Redis in every service | Redis client and cache helpers are generated for each service. Redis is required for the service to start.                                   |
| Docker Compose         | `docker-compose.yml` and `docker-compose.dev.yml` with the gateway, services, MongoDB, PostgreSQL, and Redis.                                |
| TypeScript             | Strict TypeScript workspace with shared packages, tests, and build scripts.                                                                  |
| Health checks          | `/health` and `/ready` endpoints for the gateway and every generated service.                                                                |

## Requirements

- **Node.js 22 LTS**, version `22.15.0` or newer (`>=22.15.0`). Node 20 is not supported.
- **npm 10** or newer.
- **MongoDB or PostgreSQL**. Pick one for each service: MongoDB with Mongoose, or PostgreSQL with Prisma.
- **Redis**. Every generated service needs Redis to start.
- **Docker** is optional. You only need it for the Docker Compose workflow.
- **Git** is optional. You only need it if you want `create` to initialize a repository.

Check your versions:

```bash
node -v
npm -v
```

## Create a project

Run the command and answer the prompts:

```bash
npx microservice-create create my-app
```

| Prompt                                           | What pressing Enter does                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `Project name [my-app]:`                         | Accepts the default name. Names use lowercase letters, numbers, and hyphens, and must start with a letter.         |
| `Install dependencies now [Y/n]:`                | Chooses Yes. The CLI runs `npm install` and builds the shared packages. Type `n` to skip; run `npm install` later. |
| `Initialize a git repository [y/N]:`             | Chooses No. Type `y` to run `git init`.                                                                            |
| `[INFO] Select database (1/2) [1]:`              | Selects MongoDB (Mongoose). Type `2` for PostgreSQL (Prisma).                                                      |
| `[INFO] Enter MONGODB_URI (Enter for default):`  | Uses `mongodb://127.0.0.1:27017`.                                                                                  |
| `[INFO] Enter DATABASE_URL (Enter for default):` | Uses `postgresql://postgres:postgres@127.0.0.1:5432?schema=public`.                                                |
| `[INFO] Enter REDIS_URL (Enter for default):`    | Uses `redis://127.0.0.1:6379`.                                                                                     |

Good to know:

- If a URL has an invalid format, the CLI asks again.
- If a URL has a valid format but cannot be reached, the CLI prints a warning and still saves the URL in `.env`.
- `create` writes a root `.env` file with the URLs and a random `JWT_SECRET`. `.env.example` keeps placeholders only. Never commit `.env`.
- `create` generates the project and API Gateway only. No service is generated at this step.
- To scaffold inside the current folder, run `npx microservice-create create .`. The current folder name becomes the project name, and invalid characters are converted to lowercase-with-hyphens.
- For a non-interactive run with localhost defaults, use `--yes --skip-env-prompt`:

```bash
npx microservice-create create my-app --yes --skip-env-prompt
```

You can also install the CLI globally:

```bash
npm install -g microservice-create
microservice-create --version
microservice-create create my-app
```

## Add a service

Run these commands from the project root, or use `npx` if the CLI is not installed globally:

```bash
npx microservice-create generate service orders --db prisma --port 4005
npx microservice-create generate service sales --db mongodb --port 4007
npx microservice-create generate service auth --db mongodb --port 4004
```

For a project named `my-app`, the result looks like this:

| Service  | Database            | Port   | Gateway route    | Database name   |
| -------- | ------------------- | ------ | ---------------- | --------------- |
| `orders` | PostgreSQL (Prisma) | `4005` | `/api/v1/orders` | `my_app_orders` |
| `sales`  | MongoDB (Mongoose)  | `4007` | `/api/v1/sales`  | `my_app_sales`  |
| `auth`   | MongoDB (Mongoose)  | `4004` | `/api/v1/auth`   | `my_app_auth`   |

Each `generate service` command:

- Creates the service folder under `apps/services/<name>-service`.
- Adds the service to `service-registry.json`, the gateway routes, `docker-compose.yml`, root npm scripts, and `.env.example`.
- Installs dependencies, then typechecks, builds, and tests the service. Pass `--no-verify` to skip these checks.
- Picks the next free port from the configured range (`4004` to `4010`) when `--port` is omitted.

`--db` is optional in an interactive terminal. The CLI asks `Which database do you want?` when you omit it. In scripts and non-interactive runs, pass `--db mongodb` or `--db prisma`.

### Auth service: ready to use

The CLI uses the auth template only when the service name is `auth` (or `auth-service`). Any other name gets the normal empty service.

The auth service works with both MongoDB and Prisma. Through the gateway it provides:

```text
POST http://localhost:4000/api/v1/auth/register
POST http://localhost:4000/api/v1/auth/login
POST http://localhost:4000/api/v1/auth/refresh
POST http://localhost:4000/api/v1/auth/logout
```

- `register` body: `{ "name": "...", "email": "...", "password": "..." }`. The password must be at least 8 characters.
- `login` body: `{ "email": "...", "password": "..." }`.
- Passwords are hashed with bcrypt.
- Login and register set JWT access and refresh tokens in httpOnly cookies. The JSON response also includes `data.tokens`.
- The auth middleware reads the access token from the cookie or from an `Authorization: Bearer <token>` header.
- The random `JWT_SECRET` from the root `.env` is copied into the auth service `.env`.

### Normal service: empty starter

A normal service such as `orders` or `sales` is an **empty starter**. It does **not** include CRUD endpoints, database queries, controllers, or business logic for your domain.

You get:

- A working Express app with `GET /health` and `GET /ready`.
- Database connection helpers, Redis and cache helpers, config, middleware, a Dockerfile, and a health test.
- An empty router file. For `orders`, this is `apps/services/orders-service/src/routes/order.routes.ts`:

```ts
import { Router } from "express";

const orderRouter = Router();

export default orderRouter;
```

- Controller and service files with placeholder comments.
- A basic model starter: a Mongoose model for MongoDB, or a basic model in `prisma/schema.prisma` for PostgreSQL.

You write your own routes, controllers, services, models, and business logic inside `apps/services/<name>-service/src`. For Prisma services, edit `apps/services/<name>-service/prisma/schema.prisma` when you change the data model.

## Database

Every service gets its own database. The base name comes from the project name or from the database name in your connection URL. For `my-app`, the base name is `my_app`:

| Service  | Database name   |
| -------- | --------------- |
| `auth`   | `my_app_auth`   |
| `orders` | `my_app_orders` |
| `sales`  | `my_app_sales`  |

There are only two database options:

| Option         | Database               | Env variable   | Starter                                   |
| -------------- | ---------------------- | -------------- | ----------------------------------------- |
| `--db mongodb` | MongoDB with Mongoose  | `MONGODB_URI`  | Mongoose model in `src/models/`           |
| `--db prisma`  | PostgreSQL with Prisma | `DATABASE_URL` | `prisma/schema.prisma` with a basic model |

### PostgreSQL setup

MongoDB creates a database on the first write, so you do not need to create it first. PostgreSQL needs the database before Prisma can push or migrate the schema.

During generation, the CLI tries to create the database, runs `prisma generate`, and tries `prisma db push`. If the database cannot be created automatically, the CLI prints a warning and a `CREATE DATABASE` hint.

Create the database manually when needed:

```sql
CREATE DATABASE my_app_orders;
```

Run the SQL with `psql`:

```bash
psql "postgresql://postgres:postgres@127.0.0.1:5432/postgres" -c "CREATE DATABASE my_app_orders;"
```

Or create it inside the generated project's Postgres container:

```bash
docker compose exec postgres psql -U postgres -c "CREATE DATABASE my_app_orders;"
```

Then apply the Prisma schema:

```bash
npx prisma db push --schema=apps/services/orders-service/prisma/schema.prisma
npx prisma generate --schema=apps/services/orders-service/prisma/schema.prisma
```

Use the same port and password in `DATABASE_URL` that your PostgreSQL server uses. If Docker prints `0.0.0.0:5433->5432`, use `5433` in `DATABASE_URL`, not `5432`.

### External databases

Managed databases work the same way:

- **MongoDB Atlas**: pass `mongodb+srv://...` at the `MONGODB_URI` prompt or with `--mongodb-uri`.
- **Neon or another managed PostgreSQL**: pass `postgresql://...` at the `DATABASE_URL` prompt or with `--database-url`.
- **Upstash or another managed Redis**: pass `rediss://...` at the `REDIS_URL` prompt or with `--redis-url`.

If the URL contains a database name, that name becomes the base. Each service still gets `<base>_<service>`. For example, a base of `microservice_test` gives `microservice_test_products` for the `products` service.

You can use external databases without Docker. To use an external database inside Docker Compose, set the Docker override for that service in the root `.env`:

```bash
DOCKER_DATABASE_URL_ORDERS="postgresql://user:password@neon-host/my_app_orders?sslmode=require"
DOCKER_MONGODB_URI_SALES="mongodb+srv://user:password@cluster.mongodb.net/my_app_sales"
```

Run `docker compose config` to check the final values Compose will use.

## Redis

Redis is required in every generated service. Each service installs `redis`, creates `src/lib/redis.ts` and `src/lib/cache.ts`, and writes `REDIS_URL` into its `.env`.

A service connects to the database first, then to Redis. If Redis is not reachable, the server does not start:

```text
[ERROR] Redis connection failed, server will not start. Please run Redis on localhost:6379
```

Start a local Redis server when needed:

```bash
docker run -d --name redis-dev -p 6379:6379 redis:7
```

All services share one `REDIS_URL` from the root `.env`. When you generate a new service, the CLI shows the existing `REDIS_URL` and asks you to press Enter to reuse it or type a new URL to replace it.

Local host values:

```bash
REDIS_URL=redis://127.0.0.1:6379
```

Inside a Docker container, `localhost` points to the container itself, not your machine. For localhost Redis URLs, the CLI maps the host to `host.docker.internal` and writes `DOCKER_REDIS_URL`:

```bash
# Services running on your machine
REDIS_URL=redis://127.0.0.1:6379

# Generated for Docker containers
DOCKER_REDIS_URL=redis://host.docker.internal:6379
```

Docker Compose uses `DOCKER_REDIS_URL`, then the root `REDIS_URL`, then the bundled Redis container at `redis://redis:6379`. External Redis URLs such as Upstash `rediss://...` stay unchanged in `DOCKER_REDIS_URL`.

## Project structure

This is the layout of a generated project:

```text
my-app/
├── apps/
│   ├── api-gateway/
│   │   ├── src/                 # Gateway app, proxy routes, and middleware
│   │   └── tests/
│   └── services/
│       ├── auth-service/        # Generated auth service
│       ├── orders-service/      # Generated orders service
│       └── sales-service/       # Generated sales service
├── packages/                    # Shared workspace packages and local CLI
├── scripts/                     # Dev, stop, health, and generator scripts
├── service-registry.json        # Services, ports, routes, and databases
├── docker-compose.yml           # Docker stack
├── docker-compose.dev.yml       # Development Docker overrides
├── package.json                 # Workspace scripts and dependencies
├── .env                         # Local URLs and secrets (never commit)
└── .env.example                 # Environment template with placeholders
```

Inside a service:

```text
apps/services/orders-service/
├── prisma/
│   ├── schema.prisma            # PostgreSQL schema (Prisma services only)
│   └── migrations/              # Prisma migrations (Prisma services only)
├── src/
│   ├── app.ts                   # Express app and route mounting
│   ├── server.ts                # Startup: database first, then Redis
│   ├── config/                  # Environment and database config
│   ├── controllers/             # Write request handlers here
│   ├── lib/                     # Database, Redis, and cache helpers
│   ├── middleware/              # Error, 404, and request ID middleware
│   ├── models/                  # Mongoose models (MongoDB services)
│   ├── routes/                  # Write routes here
│   ├── services/                # Write business logic here
│   └── types/
├── tests/health.test.ts
├── Dockerfile
├── .env                         # Service URLs (never commit)
└── .env.example
```

The gateway is the only public entry point. Write your application code in `apps/services/<name>-service/src` and, for Prisma, in `prisma/schema.prisma`. The CLI updates `service-registry.json`, gateway routes, Compose files, and npm scripts for you.

## Commands

Show help for any command:

```bash
microservice-create --help
microservice-create create --help
microservice-create generate --help
```

| Command                                      | What it does                                                                                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `microservice-create create [name]`          | Creates a new project with the gateway, shared packages, scripts, service registry, Compose files, and local CLI.                             |
| `microservice-create generate [type] <name>` | Generates a service, adds an artifact to a service, or removes generated items with `generate remove ...`.                                    |
| `microservice-create list`                   | Lists registered services with their port, route, and database.                                                                               |
| `microservice-create info [name]`            | Shows a project summary, or all registry details for one service.                                                                             |
| `microservice-create dev [service...]`       | Runs the full development stack in the foreground, or only the named services. Press Ctrl+C to stop them gracefully.                          |
| `microservice-create stop`                   | Stops the tracked development stack and reports any service ports still in use.                                                               |
| `microservice-create status`                 | Shows whether the tracked development runner is alive and which service ports have a listener.                                                |
| `microservice-create build`                  | Builds all workspaces, or one package with `--workspace <package>`.                                                                           |
| `microservice-create test`                   | Runs all workspace tests, or one package with `--workspace <package>`.                                                                        |
| `microservice-create validate`               | Runs `lint`, `format:check`, and `typecheck` from the root `package.json`. Missing scripts are skipped. Tests are not run.                    |
| `microservice-create doctor`                 | Checks Node and npm versions, the service registry, service folders, ports, dependencies, root scripts, and env files without changing files. |

Global options are `-h, --help` and `-v, --version`. `list`, `info`, `status`, and `doctor` support `--json`. Run `microservice-create <command> --help` for all command options.

## Docker

From a generated project root:

```bash
docker compose up --build
```

This command:

- Builds images for the gateway and every generated service.
- Starts the bundled `mongo`, `postgres`, and `redis` containers, waits for their health checks, and connects services to them.
- Publishes the gateway on host port `4000`. Generated services stay on the Compose network unless you use the dev override.
- Runs `npx prisma migrate deploy --schema=<service>/prisma/schema.prisma` before starting each Prisma service.

Useful Docker commands:

```bash
docker compose up --build
docker compose logs -f
docker compose down
docker compose config
```

Generated projects also include root npm shortcuts:

| Script                  | Command                                                                     |
| ----------------------- | --------------------------------------------------------------------------- |
| `npm run docker:up`     | `docker compose up --build`                                                 |
| `npm run docker:logs`   | `docker compose logs --follow`                                              |
| `npm run docker:down`   | `docker compose down`                                                       |
| `npm run docker:dev`    | `docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build` |
| `npm run docker:config` | `docker compose config`                                                     |

Compose reads values from the root `.env` at runtime. The `.env` file is not copied into images; `.dockerignore` excludes env files.

- **Redis**: Compose uses `${DOCKER_REDIS_URL:-${REDIS_URL:-redis://redis:6379}}`. Localhost URLs map to `host.docker.internal` through `DOCKER_REDIS_URL`. External URLs stay as they are.
- **Databases**: Each service uses `${DOCKER_MONGODB_URI_<SERVICE>:-mongodb://mongo:27017/<db>}` for MongoDB or `${DOCKER_DATABASE_URL_<SERVICE>:-postgresql://postgres:postgres@postgres:5432/<db>?schema=public}` for Prisma.
- **Auth**: The auth service requires `JWT_SECRET` in the root `.env`. `create` generates a random value; Compose fails with an error if it is missing.

The bundled `mongo` and `postgres` containers use development-only settings. They are not meant for production.

## Health checks

Check the gateway and every registered service from a generated project root:

```bash
npm run health
```

This script calls the gateway `/health`, the gateway `/ready`, and every registered service `/health`. It prints `OK` or `FAIL` and exits with code `1` if any check fails.

Direct URLs while the project is running:

| URL                            | What it checks                                                                                           |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| `http://localhost:4000/health` | Gateway health. Returns status, uptime, and timestamp. The gateway does not use a database or Redis.     |
| `http://localhost:4000/ready`  | Gateway readiness. Checks `/ready` on every registered service. Returns `200` if all are up, else `503`. |
| `http://localhost:4004/health` | Auth service health (if generated on port `4004`).                                                       |
| `http://localhost:4005/health` | Orders service health (if generated on port `4005`).                                                     |
| `http://localhost:4007/health` | Sales service health (if generated on port `4007`).                                                      |

Test with `curl`:

```bash
curl http://localhost:4000/health
curl http://localhost:4000/ready
curl http://localhost:4004/health
curl http://localhost:4005/health
curl http://localhost:4007/health
```

A service `/health` response includes `status`, `service`, `database`, `redis`, and uptime fields. The status is `ok` only when both the database and Redis are connected. Otherwise it is `degraded` and `/ready` returns `503`.

## Troubleshooting

### Port is already in use

Error:

```text
Cannot start the development stack because these ports are unavailable:
```

Stop the tracked stack and check the ports:

```bash
npm run stop:all
npx microservice-create status
```

Stop the other process that holds the port, or choose a free port when generating a service:

```bash
npx microservice-create generate service billing --db mongodb --port 4006
```

### Redis connection fails

Error:

```text
[ERROR] Redis connection failed, server will not start. Please run Redis on localhost:6379
```

Start Redis on `localhost:6379`:

```bash
docker run -d --name redis-dev -p 6379:6379 redis:7
```

If Redis runs on another host or port, update `REDIS_URL` in the root `.env` and in the service `.env`. For Docker, check `DOCKER_REDIS_URL` in the root `.env`.

### Database is missing

For MongoDB, make sure the MongoDB server is reachable from `MONGODB_URI` (local `127.0.0.1:27017` or Atlas).

For PostgreSQL with Prisma, create the database and apply the schema:

```sql
CREATE DATABASE my_app_orders;
```

```bash
psql "postgresql://postgres:postgres@127.0.0.1:5432/postgres" -c "CREATE DATABASE my_app_orders;"
npx prisma db push --schema=apps/services/orders-service/prisma/schema.prisma
```

Inside Docker Compose:

```bash
docker compose exec postgres psql -U postgres -c "CREATE DATABASE my_app_orders;"
```

Check the port and password in `DATABASE_URL`. If PostgreSQL is mapped to host port `5433`, use `5433` in the URL.

### Node version is too old

Check your versions:

```bash
node -v
npm -v
```

If `node -v` is lower than `v22.15.0`, install Node.js 22 LTS (`>=22.15.0`). Node 20 is not supported. Restart your terminal, run `npm install` again in the project, and run `npx microservice-create doctor` to check the workspace.

## Repository development

These commands are for developing this repository. They need Node.js 22 LTS (`>=22.15.0`) and npm 10 or newer.

```bash
# 1. Install workspace dependencies
npm run install:all

# 2. Build every package and the CLI
npm run build

# 3. Run the full test suite
npm test

# 4. Run static checks
npm run typecheck
npm run lint
npm run format:check

# 5. Run the CLI from source
npm run msc -- --help

# 6. Rebuild the scaffold shipped inside the npm package
npm run build:scaffold
```

Other root scripts include `npm run doctor` and `npm run validate`. `validate` runs lint, format check, and typecheck; it does not run tests.

## Repository structure

```text
microservice-create/
├── packages/
│   ├── cli/                      # npm package: microservice-create
│   │   ├── framework/            # API Gateway and project scripts copied into new projects
│   │   ├── scaffold/             # Generated package scaffold (gitignored)
│   │   ├── src/                  # CLI source and command implementations
│   │   ├── templates/            # Project, service, auth, and artifact templates
│   │   └── tests/
│   ├── config/                   # @microservice-create/config
│   ├── database/                 # @microservice-create/database
│   ├── errors/                   # @microservice-create/errors
│   ├── http-client/              # @microservice-create/http-client
│   ├── logger/                   # @microservice-create/logger
│   ├── messaging/                # @microservice-create/messaging
│   ├── security/                 # @microservice-create/security
│   ├── shared-types/             # @microservice-create/shared-types
│   └── telemetry/                # @microservice-create/telemetry
├── scripts/
│   ├── build-scaffold.ts         # Builds packages/cli/scaffold
│   └── prepare-cli-bundle.mjs    # Stages and cleans the bundled config dependency
├── docs/                         # Static documentation site
│   ├── index.html
│   └── styles.css
├── package.json                  # Root workspace scripts and tooling
└── README.md
```

### Shared framework packages

| Package                             | Purpose                                                             |
| ----------------------------------- | ------------------------------------------------------------------- |
| `@microservice-create/config`       | Environment loading, validation, byte-size parsing, workspace paths |
| `@microservice-create/errors`       | Error classes, normalization, Express error middleware              |
| `@microservice-create/logger`       | Pino logger factory, HTTP logger, redaction, file rotation          |
| `@microservice-create/shared-types` | Common response, health, and readiness types                        |
| `@microservice-create/database`     | MongoDB, PostgreSQL, and MySQL adapters with connect retries        |
| `@microservice-create/http-client`  | HTTP client with retries, timeouts, and a circuit breaker           |
| `@microservice-create/messaging`    | RabbitMQ publisher and subscriber with a JSON envelope              |
| `@microservice-create/security`     | Rate limiter and body size limit middlewares                        |
| `@microservice-create/telemetry`    | Opt-in OpenTelemetry tracing (disabled by default)                  |

### How the scaffold works

- `packages/cli/framework/` holds the API Gateway and project scripts that are copied into every new project.
- `packages/cli/templates/` holds root project files, service templates, auth service templates, and artifact templates.
- `packages/cli/scaffold/` is a generated copy of the workspace packages, framework files, and root config files. It is built by `npm run build:scaffold` and is gitignored.
- When the CLI runs from this repository, it copies files from the workspace checkout. When it runs from the installed npm package, it copies from `packages/cli/scaffold/`. Both paths are covered by tests in `packages/cli/tests/`.

## Publishing

Only `microservice-create` is published to npm. `@microservice-create/config` is bundled inside the CLI package. The other framework packages are private and are consumed from source by created projects.

During `prepack`, the CLI package rebuilds the scaffold and stages a real copy of `@microservice-create/config` with its runtime dependencies (`dotenv` and `zod`) under `packages/cli/node_modules/@microservice-create/config`. `bundledDependencies` includes that copy in the tarball. `postpack` removes the staged copy.

```bash
# 1. Verify everything
npm run typecheck
npm run lint
npm test
npm run build:all
npm run build:scaffold

# 2. Inspect the package contents
npm pack --dry-run --workspace microservice-create

# 3. Publish the CLI only
npm publish --workspace microservice-create
```

The CLI package ships `dist`, `templates`, and `scaffold` (see `files` in `packages/cli/package.json`). `@microservice-create/config` is not published separately.

## Known limitations

- Normal generated services are empty starters. They do not include domain CRUD endpoints or business logic.
- The auth service covers registration, login, bcrypt hashing, JWT access and refresh tokens, and cookie handling. Sessions and multi-factor authentication are not included.
- `npm audit` reports moderate vulnerabilities in the development toolchain through ESLint. They do not ship in runtime images because dev dependencies are excluded with `npm ci --omit=dev`. `npm audit fix --force` proposes an invalid downgrade of ESLint, so it is not applied.
- The local MongoDB and PostgreSQL containers in generated projects use development-only settings and are intended only for local development.

## Production hardening

Before deploying a generated project to production:

1. Use a managed database or a hardened self-hosted database with authentication, TLS, backups, and least-privilege users.
2. Store secrets in a secret manager, not in `.env` files or images.
3. Put the gateway behind a trusted reverse proxy or load balancer with TLS, and configure `TRUST_PROXY` correctly.
4. Replace permissive local CORS settings with explicit allowed origins.
5. Add authentication and authorization where needed, and protect service-to-service calls.
6. Use private networking or network policies so internal services and databases are not publicly reachable.
7. Configure centralized log collection, alerting, metrics, and tracing. The telemetry package provides opt-in OpenTelemetry tracing, but a collector and instrumentation wiring still need setup.
8. Tune `RATE_LIMIT_WINDOW_MS` and `RATE_LIMIT_MAX` per service, client, and endpoint, and add request quotas where needed.
9. Add dependency scanning, image scanning, and a process for updating base images.
10. Add backup and restore tests for every database.
11. Review database indexes and query performance under realistic load.
12. Add CI checks for install, typecheck, lint, test, build, and container scanning.

## Links

- [GitHub Repository](https://github.com/sharmasatyam121104-devloper/microservice-create)
- [Documentation](https://github.com/sharmasatyam121104-devloper/microservice-create/blob/main/docs/index.html)
- [Issues](https://github.com/sharmasatyam121104-devloper/microservice-create/issues)
