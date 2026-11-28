# microservice-create

CLI to create and manage microservice-scapfold projects and services.

## Quick Start

```bash
npx microservice-create create my-app
cd my-app
npm install
npm run dev
```

Generate the bundled auth template from inside the new project:

```bash
npx microservice-create generate service auth
```

The command asks `Auth ke liye kaun sa database chahiye?` and offers MongoDB (Mongoose) or PostgreSQL (Prisma). Use `--auth-db mongodb` or `--auth-db prisma` for non-interactive runs. MongoDB generation adds `MONGO_URI` to the service `.env` and a Mongoose `User` model; Prisma generation adds `prisma/schema.prisma`, `DATABASE_URL` in the service `.env`, and `@prisma/client`. `JWT_SECRET` remains in the root `.env` created by `create`.

It mounts `/api/v1/auth/register`, `/api/v1/auth/login`, `/api/v1/auth/refresh`, and `/api/v1/auth/logout` (through the gateway) and uses bcrypt plus JWT access/refresh cookies. `create` writes a root `.env` with a random `JWT_SECRET`; keep that value secret and replace it with a managed secret in production.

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

Its only npm dependency is [`@microservice-scapfold/config`](https://www.npmjs.com/package/@microservice-scapfold/config).

## Requirements

- Node.js >= 22.15.0
- npm >= 10

See the repository README and [`docs/index.html`](../../docs/index.html) for full documentation.
