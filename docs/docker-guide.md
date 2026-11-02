# Docker Guide

This project includes multi-stage Dockerfiles for every service and two Compose files:

- `docker-compose.yml`: production-style local stack.
- `docker-compose.dev.yml`: development overrides with extra ports exposed.

Both files use the repository root as the build context so the images can install npm workspaces and shared packages.

## Prerequisites

- Docker Desktop or Docker Engine with Compose v2.
- The Docker daemon must be running. `docker --version` only proves the CLI is installed; it does not prove the engine is available. Check with:

```powershell
docker info
```

If you see `open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`, start Docker Desktop and wait until it reports that the engine is running.

## Start the production-style stack

```powershell
npm run docker:up
```

This is equivalent to:

```powershell
docker compose up --build
```

It runs in the foreground and streams logs. Press `Ctrl+C` to stop.

To run in the background:

```powershell
docker compose up --build -d
```

Then open:

- Gateway: `http://localhost:4000`
- Gateway health: `http://localhost:4000/health`
- Gateway readiness: `http://localhost:4000/ready`

Only port `4000` is published in the base stack. Internal services and MongoDB are reachable only on the Compose network.

## Start the development stack

```powershell
npm run docker:dev
```

This merges both Compose files and runs:

```powershell
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

The development stack additionally:

- Publishes MongoDB on `localhost:27017`.
- Publishes auth-service on `localhost:4001`.
- Publishes user-service on `localhost:4002`.
- Publishes example-service on `localhost:4003`.
- Publishes notification-service on `localhost:4004`.
- Publishes generated services whose registry entry has `exposeInDev: true`.
- Sets `NODE_ENV=development` and `LOG_LEVEL=debug`.
- Sets gateway CORS to `*`.

The services still use container hostnames inside the Compose network. Do not change `MONGODB_URI` to `localhost` for a containerized service; `localhost` inside the container refers to the container itself.

## Stop the stack

```powershell
npm run docker:down
```

Remove volumes as well, including the MongoDB data volume:

```powershell
docker compose down --volumes
```

This permanently deletes local database data.

## Follow logs

```powershell
npm run docker:logs
```

Or for one service:

```powershell
docker compose logs --follow api-gateway
docker compose logs --follow mongo
```

## Build images without starting

Build everything:

```powershell
docker compose build
```

Build one service:

```powershell
docker compose build user-service
```

Build directly with a Dockerfile:

```powershell
docker build -f apps/services/user-service/Dockerfile -t microservice-scapfold/user-service:local .
```

The build context must be the repository root, not the service directory, because the image installs the npm workspace.

## Rebuild after code changes

Compose does not automatically rebuild images when source files change.

```powershell
docker compose up --build
```

If a change seems to be ignored, rebuild without cache for that service:

```powershell
docker compose build --no-cache user-service
```

## Validate Compose without Docker running

```powershell
npm run docker:config
```

This parses and expands the Compose files and catches syntax errors. It does not need the Docker engine.

## What the Dockerfiles do

Every service uses the same multi-stage pattern:

1. `base`: `node:22-alpine` with `/app` as the working directory.
2. `dependencies`: copies the root lockfile and every workspace `package.json`, then runs `npm ci`.
3. `build`: copies shared packages and the target service, builds shared packages, then builds the service with `tsc`.
4. `runtime`: installs production dependencies only with `npm ci --omit=dev`, copies built `dist` output, creates `/app/logs`, changes ownership to the non-root `node` user, and starts the compiled `server.js`.

Notes:

- The image runs as `node`, not `root`.
- The runtime image excludes TypeScript source, tests, and dev dependencies.
- The service listens on the `PORT` value supplied by Compose.
- The Docker health check uses Node's built-in `fetch` against `/health`.
- Shared packages are compiled before the service so imports resolve to JavaScript.

## Compose topology

```text
mongo                 internal 27017, published 27017 in dev only
auth-service          internal 4001, published 4001 in dev only
user-service          internal 4002, published 4002 in dev only
example-service       internal 4003, published 4003 in dev only
notification-service  internal 4004, published 4004 in dev only
api-gateway           internal and published 4000
```

- All services join the `backend` bridge network.
- MongoDB data is stored in the named volume `mongo-data`.
- Database-backed services wait for MongoDB to become healthy.
- The gateway waits for all registered services to become healthy.
- Health checks use `start_period` and retries to avoid startup flapping.
- Generated service, gateway environment, gateway dependency, and development port blocks are marker-delimited and maintained by `npm run generate:service` from `service-registry.json`.

## Container logs versus file logs

The Compose stack sets `LOG_TO_FILE=false`. Logs go to standard output and are available through `docker compose logs`.

File logging inside a container is disabled on purpose:

- Container filesystems are ephemeral.
- Collecting stdout is the standard container pattern.
- Writing log files inside the image can cause permission and disk growth issues.

If you enable file logging in a container, mount a volume for `logs` and manage rotation. Otherwise the files disappear when the container is recreated.

## Data persistence

MongoDB data persists in the `mongo-data` volume across `docker compose down` and `docker compose up`. It is removed by:

```powershell
docker compose down --volumes
```

The seed database name configured on the Mongo container is `microservice_scapfold`, but the services use their own databases:

- `microservice_scapfold_user`
- `microservice_scapfold_example`

MongoDB creates each database on first write.

## Common problems

### The Docker daemon is not running

Start Docker Desktop, wait for the engine, then run `docker info`. Retry the command after it succeeds.

### A port is already in use

Stop the conflicting process or change the published port. For example, change `"4000:4000"` in a Compose override to `"4100:4000"`. The container still listens on `4000`.

### A service is unhealthy

```powershell
docker compose ps
docker compose logs user-service
```

Check `/ready` inside the container. Data services report MongoDB status. The gateway reports every downstream dependency.

### The gateway returns 502

The gateway reached a downstream service but the request failed. Check that service's logs and health.

### The gateway returns 504

The downstream request exceeded `PROXY_TIMEOUT_MS`. Check downstream latency or raise the timeout.

### MongoDB data looks empty after a setup change

Confirm the service is using the expected `MONGODB_URI`. A different database name or server creates a separate database. Also confirm you did not run `docker compose down --volumes`.

### Builds are slow

The first build downloads the MongoDB image, the Node base image, and all npm packages. Later builds reuse layers. Avoid `--no-cache` unless necessary.

## Production hardening

The Compose files are for local development and demonstrations. Before production:

1. Enable MongoDB authentication and TLS.
2. Do not publish MongoDB or internal service ports.
3. Inject secrets from a secret manager, not Compose files.
4. Use a managed database or a properly administered MongoDB cluster.
5. Put the gateway behind a TLS-terminating load balancer or reverse proxy.
6. Set `TRUST_PROXY=true` only when that proxy is trusted.
7. Configure explicit CORS origins.
8. Pin image digests and run image and dependency scanning.
9. Configure a production log driver and centralized log collection.
10. Add resource limits, restart policies, and horizontal scaling appropriate to your platform.
11. Add health check tuning for your orchestrator.
12. Back up and test restore procedures for every database.
