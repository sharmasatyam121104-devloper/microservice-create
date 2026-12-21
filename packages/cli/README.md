# microservice-create

CLI to create and manage microservice-create projects and services.

## Quick Start

One-off run with npx:

```bash
npx microservice-create create my-app
cd my-app
npm install
npm run dev
```

Or install globally:

```bash
npm install -g microservice-create
microservice-create create my-app
cd my-app
npm install
npm run dev
```

Generate a service from inside the new project:

```bash
npx microservice-create generate service orders --db prisma
npx microservice-create generate service products --db mongodb
```

Every service must choose one database. Interactive runs ask `Which database do you want?` and offer MongoDB (Mongoose) or PostgreSQL (Prisma). Use `--db mongodb` or `--db prisma` for non-interactive runs. MongoDB generation adds `MONGODB_URI` to the service `.env` and a Mongoose `User` model; Prisma generation adds `prisma/schema.prisma`, `DATABASE_URL` in the service `.env`, and `@prisma/client`.

Every service also gets compulsory Redis: the `redis` package, `src/lib/redis.ts`, `src/lib/cache.ts`, `REDIS_URL="redis://localhost:6379"`, a fatal startup gate, and a `redis` service in `docker-compose.yml`. The server connects the database first, then Redis; if Redis cannot connect it exits with `[ERROR] Redis connection failed, server will not start. Please run Redis on localhost:6379`. `GET /health` reports `database`, `redis`, and `status`.

Normal services mount an empty router at `/api/v1/<name>` and ship blank `routes/`, `controllers/`, `services/`, and Mongoose `models/` starters; they contain no auth code. Only `generate service auth` mounts `/api/v1/auth/register`, `/login`, `/refresh`, and `/logout` (through the gateway) and uses bcrypt plus JWT access/refresh cookies. `create` writes a root `.env` with a random `JWT_SECRET`; keep that value secret and replace it with a managed secret in production.

## Commands

| Command            | Purpose                                                     |
| ------------------ | ----------------------------------------------------------- |
| `create [name]`    | Create a new microservices project (interactive or `--yes`) |
| `generate <name>`  | Generate a service, module, or artifact                     |
| `list`             | List registered services                                    |
| `info [name]`      | Show project or service details                             |
| `dev [service...]` | Run the development stack or selected services              |
| `stop`             | Stop the tracked development stack                          |
| `status`           | Show development stack status (`--json` supported)          |
| `build`            | Build the workspace (optionally `--workspace`)              |
| `test`             | Run workspace tests                                         |
| `validate`         | Lint, format, and typecheck without tests                   |
| `doctor`           | Check the workspace for common problems                     |

## What gets installed

The package ships three directories:

- `dist/` — compiled CLI.
- `templates/` — project, service, module, and artifact templates.
- `scaffold/` — the packaged workspace source (`scripts/`, `packages/`, `apps/api-gateway`, root config files) that `create` copies into new projects.

The CLI uses [`@microservice-create/config`](https://github.com/sharmasatyam121104-devloper/microservice-create/tree/main/packages/config), which is bundled inside this package and is not published separately.

## Requirements

- Node.js 22 LTS (`>=22.15.0`, verified with `22.17.0`; Node 20 LTS is not supported by current dependencies)
- npm >= 10

See the [repository README](https://github.com/sharmasatyam121104-devloper/microservice-create#readme) and [`docs/index.html`](https://github.com/sharmasatyam121104-devloper/microservice-create/blob/main/docs/index.html) for full documentation.
