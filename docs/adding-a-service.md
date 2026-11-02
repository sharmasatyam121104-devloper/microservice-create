# Adding a Service

Use the generator for new services. It creates a working service and updates every shared registration point without manual edits.

## Quick start

From the repository root:

```powershell
npm run generate:service -- billing
```

This creates `billing-service` with:

| Item           | Value                                       |
| -------------- | ------------------------------------------- |
| Directory      | `apps/services/billing-service`             |
| npm package    | `@microservice-scapfold/billing-service`    |
| Port           | next free port from `service-registry.json` |
| Route prefix   | `/api/v1/billing`                           |
| Database       | `microservice_scapfold_billing`             |
| Dev script     | `npm run dev:billing`                       |
| Starter module | `src/modules/example`                       |

The generator validates the name, port, route, and database, then:

- Creates the service source, tests, `package.json`, `tsconfig.json`, `.env.example`, `README.md`, and `Dockerfile`.
- Adds the service to `service-registry.json`.
- Updates the gateway environment and dependency blocks in `docker-compose.yml`.
- Adds the service block to `docker-compose.yml` and the development port mapping to `docker-compose.dev.yml`.
- Adds `dev:billing` and refreshes the root `dev` and `build:services` scripts.
- Adds the gateway URL to `.env.example`.
- Refreshes the workspace `package.json` copy lists in every service Dockerfile.
- Runs `npm install`, builds shared packages, then typechecks, builds, and tests the new service.

If any step fails, the generator restores the files it changed and removes the new service directory.

## Options

```powershell
npm run generate:service -- <name> [options]
```

| Option            | Meaning                                                                |
| ----------------- | ---------------------------------------------------------------------- |
| `--port <number>` | Use a specific port inside the configured registry range.              |
| `--no-database`   | Generate a stateless service with an in-memory example repository.     |
| `--no-dev-expose` | Do not publish the service port in `docker-compose.dev.yml`.           |
| `--dry-run`       | Validate and print the plan without changing files or running install. |

Print usage with `npm run generate:service:help`. npm consumes `--help` for itself when passed through `npm run`.

Examples:

```powershell
npm run generate:service -- billing --port 3005
npm run generate:service -- audit --no-database
npm run generate:service -- billing --dry-run
npm run generate:service -- billing --port 4005 --no-dev-expose
```

Ports must be unique and inside the configured range. Automatic allocation starts at `portRange.assignmentStart` and picks the first free port up to `portRange.end`. Existing services use `4000` through `4004`; the next automatic port is `4005`.

### npm argument handling

npm 11 treats unknown `--flags` as npm configuration before running the script. The generator reads those values and still applies `--port`, `--no-database`, `--no-dev-expose`, and `--dry-run`, but npm prints warnings. To avoid the warnings, add an extra separator:

```powershell
npm run generate:service -- billing -- --dry-run
```

The first `--` belongs to `npm run`; the second passes the remaining flags to the generator.

## What the registry controls

`service-registry.json` is the source of truth:

```json
{
  "name": "billing-service",
  "type": "service",
  "packageName": "@microservice-scapfold/billing-service",
  "directory": "apps/services/billing-service",
  "port": 4005,
  "internalUrl": "http://billing-service:4005",
  "routePrefix": "/api/v1/billing",
  "envKey": "BILLING_SERVICE_URL",
  "slug": "billing",
  "hasDatabase": true,
  "databaseName": "microservice_scapfold_billing",
  "exposeInDev": true,
  "generated": true
}
```

The gateway builds its proxy routes from every registry entry with `type: "service"`. It does not contain a hardcoded service list. The gateway defaults each target to `http://127.0.0.1:<port>` and reads `<envKey>` to override it.

## After generation

The generated `src/modules/example` module is intentionally working code. Run it first:

```powershell
npm run dev:billing
```

Then test through the gateway:

```powershell
Invoke-RestMethod -Uri http://localhost:4000/api/v1/billing/items
```

Create an item:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/v1/billing/items `
  -ContentType "application/json" `
  -Body '{"title":"First billing item","description":"Created through the gateway"}'
```

Keep the controller, service, repository, schema, model, and route boundaries when replacing the starter. Rename `example` to your business concept with your editor's rename-symbol feature:

1. Rename `src/modules/example` to `src/modules/billing`.
2. Rename `example.*.ts` files to `billing.*.ts`.
3. Rename exported symbols consistently, including `exampleRouter`, `ExampleItem`, schemas, and repository functions.
4. Mount the renamed router at the same route prefix in `src/routes/index.ts`.
5. Update tests and MongoDB model/collection names.

Do not change the public route prefix unless you also update `routePrefix` in `service-registry.json`. The gateway and the service must agree.

## Stateless services

Use `--no-database` when the service does not own data:

```powershell
npm run generate:service -- audit --no-database
```

The generator omits MongoDB configuration, the Mongoose model, and the database Docker dependency. The example repository uses an in-memory `Map`, so data resets when the process restarts. Replace it with a real dependency only if the service needs one.

## Verification

The generator already runs install, shared package build, typecheck, service build, and service tests. Before committing a new service, run the full repository checks:

```powershell
npm run install:all
npm run build:all
npm run typecheck:all
npm run lint
npm test:all
npm run format:check
npm run docker:config
```

Start the local stack and check readiness:

```powershell
docker compose up -d mongo
npm run dev:all
Invoke-RestMethod -Uri http://localhost:4000/ready
```

The gateway readiness response includes every registered service. A generated database-backed service reports `up` only after MongoDB is connected.

Build the image when Docker is available:

```powershell
docker compose build billing-service
```

## Manual fallback

Use the generator unless it cannot run. If you must add a service manually, keep these invariants:

1. Add a valid entry to `service-registry.json`, including a unique name, package, directory, port, route prefix, environment key, and database name.
2. Add `apps/services/<name>/package.json` and run `npm install` from the root.
3. Add the service block between the `GENERATED SERVICES` markers in `docker-compose.yml`, and the gateway URL/dependency between the gateway markers.
4. Add the development override between the `GENERATED DEV SERVICES` markers in `docker-compose.dev.yml`.
5. Add its package to the `WORKSPACE MANIFESTS` block in every service Dockerfile.
6. Refresh the root `dev` and `build:services` scripts, or add `dev:<name>` and run the generator for a later service.
7. Update the generated service's `.env.example`, README, tests, Dockerfile port, health check, and command.
8. Add the gateway variable to `.env.example`.

Do not hand-edit inside generated marker blocks if you plan to run the generator again; those blocks are rewritten from the registry.

## Service-to-service communication

If `billing-service` needs data from `user-service`:

1. Add `USER_SERVICE_URL` to the billing service environment schema.
2. Call the user service HTTP API with a timeout.
3. Propagate `x-request-id` and `x-correlation-id`.
4. Handle timeouts and non-2xx responses with a clear error.
5. Do not import the user service's Mongoose model or query its database.

Example:

```ts
const response = await fetch(`${env.USER_SERVICE_URL}/api/v1/users/${userId}`, {
  headers: {
    "x-request-id": request.requestId,
    "x-correlation-id": request.correlationId,
  },
  signal: AbortSignal.timeout(2000),
});
```

Decide explicitly whether a downstream failure should fail the request, return partial data, or retry. Do not add retries blindly for non-idempotent operations.

## Checklist

- [ ] `npm run generate:service -- <name>` completed successfully.
- [ ] `service-registry.json` contains the new entry.
- [ ] Gateway route works through `http://localhost:4000/api/v1/<name>`.
- [ ] `npm run dev:all` includes the new service.
- [ ] `npm run build:all` includes the new service.
- [ ] Compose base and development configurations validate.
- [ ] Dockerfiles include the new workspace manifest.
- [ ] The starter module is renamed or intentionally retained.
- [ ] Full typecheck, lint, tests, and formatting checks pass.
- [ ] No secrets, direct cross-service database access, or business logic in the gateway.
