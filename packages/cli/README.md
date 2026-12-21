# microservice-create

TypeScript microservices project banane aur manage karne wala CLI: API gateway, services, database, Redis, aur Docker setup sab included.

- API gateway port `4000` par public entry point ke roop me kaam karta hai.
- Auth service ready milti hai: register, login, refresh, logout, bcrypt password hashing, aur JWT access/refresh cookies.
- Har service ka apna database hota hai: MongoDB (Mongoose) ya PostgreSQL (Prisma).
- Redis har service ke liye compulsory hai; Redis connected na ho to service start nahi hoti.
- Project ke saath Docker Compose files, health checks, tests, aur shared packages generated hote hain.

## Requirements

Ye cheezein pehle ready rakho:

- **Node.js 22 LTS, minimum `v22.15.0`** (`>=22.15.0`). Node 20 ya purana supported nahi hai.
- **npm 10 ya usse naya** (`>=10`).
- **MongoDB ya PostgreSQL**: jo database aap `--db mongodb` ya `--db prisma` se choose karoge, wo reachable hona chahiye. Local server ya managed database (MongoDB Atlas, Neon Postgres) dono chalte hain.
- **Redis**: har generated service ko Redis chahiye. Local Redis ya managed Redis (Upstash) chalega.
- **Docker optional hai** sirf `docker compose` workflow ke liye. Bina Docker ke bhi local MongoDB/PostgreSQL/Redis ke saath project chal sakta hai.

Version check karo:

```bash
node -v
npm -v
```

`node -v` ka output `v22.15.0` ya usse higher hona chahiye.

## Install aur pehla project

### npx se (sabse fast)

```bash
npx microservice-create create my-app
cd my-app
npm install
npm run dev:all
```

`create` default me dependencies install karta hai, phir bhi agar aapne install prompt par `n` choose kiya ya install fail hua tha, to `npm install` zaroor chalao.

### Global install

```bash
npm install -g microservice-create
microservice-create --version
microservice-create create my-app
cd my-app
npm install
npm run dev:all
```

Pehle project me sirf API gateway hota hai. Gateway start hone ke baad `http://localhost:4000/health` open karke check kar sakte ho. Services next section se generate hongi.

### Terminal me kya kya puchega

`create` interactively ye questions poochhta hai:

1. **Project name**: `Project name [my-app]:`
   Enter dabane se bracket wala default name accept ho jata hai. Name lowercase letters, numbers, aur hyphens se bana ho aur letter se start ho.
2. **Dependencies install karni hain?**: `Install dependencies now [Y/n]:`
   Enter = Yes. CLI `npm install` chalata hai aur shared packages build karta hai. `n` likhne par skip hota hai; tab aapko baad me `npm install` chalana hoga.
3. **Git repository banani hai?**: `Initialize a git repository [y/N]:`
   Enter = No. `y` likhne par `git init` hota hai.
4. **Database choice**:
   ```text
   [INFO] Which database will your first service use?
   [INFO] 1) MongoDB (Mongoose)
   [INFO] 2) PostgreSQL (Prisma)
   [INFO] Select database (1/2) [1]:
   ```
   Enter = MongoDB (option 1). PostgreSQL ke liye `2` type karo.
5. **Database URL**: `[INFO] Enter MONGODB_URI (Enter for default):` ya `[INFO] Enter DATABASE_URL (Enter for default):`
   Enter dabane se localhost default use hota hai:
   - MongoDB: `mongodb://127.0.0.1:27017`
   - PostgreSQL: `postgresql://postgres:postgres@127.0.0.1:5432?schema=public`
6. **Redis URL**: `[INFO] Enter REDIS_URL (Enter for default):`
   Enter dabane se default `redis://127.0.0.1:6379` use hota hai.

URL format galat hua to CLI dobara poochhta hai. Format sahi hai lekin server reachable nahi hai, to `[WARN] Could not connect...` print hota hai aur URL `.env` me save ho jata hai; generation rukti nahi.

`create` root `.env` me random `JWT_SECRET` bhi likhta hai. `.env` ko git me commit mat karo.

Non-interactive defaults ke saath:

```bash
npx microservice-create create my-app --yes --skip-env-prompt
```

## Service banana

Global install ke baad direct command chalao. Agar global install nahi kiya hai, to command ke aage `npx` lagao (jaise `npx microservice-create generate ...`), ya generated project ke root me `npm run msc -- generate ...` chalao.

```bash
microservice-create generate service orders --db prisma --port 4005
microservice-create generate service sales --db mongodb --port 4007
microservice-create generate service auth --db mongodb --port 4004
```

`my-app` project ke liye result:

| Service  | Database            | Port   | Gateway route    | Database name   |
| -------- | ------------------- | ------ | ---------------- | --------------- |
| `orders` | PostgreSQL (Prisma) | `4005` | `/api/v1/orders` | `my_app_orders` |
| `sales`  | MongoDB (Mongoose)  | `4007` | `/api/v1/sales`  | `my_app_sales`  |
| `auth`   | MongoDB (Mongoose)  | `4004` | `/api/v1/auth`   | `my_app_auth`   |

Har `generate service` ye kaam karta hai:

- `apps/services/<name>-service` folder banata hai.
- `service-registry.json`, gateway route, `docker-compose.yml`, root npm scripts, aur `.env.example` update karta hai.
- Dependencies install karta hai, phir service ka typecheck, build, aur tests chalata hai (jab tak `--no-verify` na do).
- `--port` na do to configured port range (`4004` se `4010`) me se next free port choose karta hai.

Interactive run me `--db` chhodne par CLI `Which database do you want?` poochhta hai. Non-interactive run me `--db mongodb` ya `--db prisma` dena zaroori hai.

### Normal service me kya milta hai

Normal service sirf **khaali structure** deti hai. Koi ready-made CRUD endpoints ya auth code nahi milta. Aapko apna code khud likhna hai.

Example: `orders` service ki route file `apps/services/orders-service/src/routes/order.routes.ts` me sirf itna hota hai:

```ts
import { Router } from "express";

const orderRouter = Router();

export default orderRouter;
```

Controller aur service files me sirf placeholder comments hote hain. Database ke liye MongoDB me basic Mongoose model starter milta hai, aur Prisma me `prisma/schema.prisma` me basic model starter milta hai. Apne routes, controllers, business logic, aur model changes aap `apps/services/<name>-service/src` me likhte ho. Health endpoints, database connection, Redis connection, aur cache helpers pehle se generated hote hain.

### Auth service alag hai

Sirf service name `auth` (ya `auth-service`) hone par special auth template use hota hai. Kisi aur naam se auth service generate karoge to wo normal khaali service banegi.

```bash
microservice-create generate service auth --db mongodb --port 4004
```

Auth service gateway ke through ye endpoints deti hai:

```text
POST http://localhost:4000/api/v1/auth/register
POST http://localhost:4000/api/v1/auth/login
POST http://localhost:4000/api/v1/auth/refresh
POST http://localhost:4000/api/v1/auth/logout
```

- `register` body: `{ "name": "...", "email": "...", "password": "..." }` (password minimum 8 characters).
- `login` body: `{ "email": "...", "password": "..." }`.
- Password bcrypt se hash hota hai.
- Login/register par JWT access aur refresh tokens httpOnly cookies me set hote hain; response JSON me `data.tokens` bhi milta hai.
- `authMiddleware` access token ko cookie ya `Authorization: Bearer <token>` header se check karta hai.
- `--db mongodb` aur `--db prisma` dono ke saath auth service kaam karti hai.

Root `.env` ka random `JWT_SECRET` auth service ke `.env` me bhi set hota hai. Isko secret rakho.

## Database

Har service ka **apna alag database** hota hai. Base name project name (ya database URL me diya gaya database name) se banta hai, aur service ka short name uske aage lagta hai. `my-app` project ka base `my_app` hai, isliye:

| Service  | Database name   |
| -------- | --------------- |
| `auth`   | `my_app_auth`   |
| `orders` | `my_app_orders` |
| `sales`  | `my_app_sales`  |

Supported choices sirf do hain:

- `--db mongodb`: MongoDB with Mongoose. Service `.env` me `MONGODB_URI` hota hai, jaise `mongodb://127.0.0.1:27017/my_app_sales`.
- `--db prisma`: PostgreSQL with Prisma. Service `.env` me `DATABASE_URL` hota hai, aur `prisma/schema.prisma` generated hota hai.

### Database pehle banana padega ya nahi?

- **MongoDB**: pehle database banane ki zaroorat nahi. MongoDB server reachable ho (local `127.0.0.1:27017` ya Atlas), database pehle document save hone par ban jata hai.
- **PostgreSQL (Prisma)**: database pehle se hona chahiye jab Prisma schema push/migrate hota hai. CLI generation ke time URL se database banane ki koshish karta hai. Agar permission ya connection ki wajah se auto-create fail ho, to warning aati hai aur `CREATE DATABASE` hint print hota hai. Us case me manually banao:

```sql
CREATE DATABASE my_app_orders;
```

`psql` se:

```bash
psql "postgresql://postgres:postgres@127.0.0.1:5432/postgres" -c "CREATE DATABASE my_app_orders;"
```

Generated project ke Docker Postgres container me (project root se, jab stack up ho):

```bash
docker compose exec postgres psql -U postgres -c "CREATE DATABASE my_app_orders;"
```

Database banane ke baad schema apply karo:

```bash
npx prisma db push --schema=apps/services/orders-service/prisma/schema.prisma
```

`DATABASE_URL` me port aur password wahi hona chahiye jo Postgres chal raha hai. Agar Postgres `5433` par mapped hai to URL me `5432` ki jagah `5433` likho.

### External database

Bahar ka managed database bhi chalega:

- MongoDB Atlas ka `mongodb+srv://...` URL `MONGODB_URI` prompt ya `--mongodb-uri` me do.
- Neon ya kisi aur managed Postgres ka `postgresql://...` URL `DATABASE_URL` prompt ya `--database-url` me do.
- Redis ke liye Upstash ka `rediss://...` URL `REDIS_URL` prompt ya `--redis-url` me do.

URL me database name diya hua hoga to wahi base name banega, aur har service ke liye `<base>_<service>` use hoga. External database use karte ho to Docker me local database container hona zaroori nahi hai.

## Redis

Redis **har generated service ke liye compulsory** hai. CLI `redis` package install karta hai, `src/lib/redis.ts` aur `src/lib/cache.ts` banata hai, aur service `.env` me `REDIS_URL` likhta hai.

Server start hote waqt pehle database connect hota hai, phir Redis. Redis connect na ho to server start nahi hota aur ye error deta hai:

```text
[ERROR] Redis connection failed, server will not start. Please run Redis on localhost:6379
```

Root `.env` me ek hi `REDIS_URL` sab services ke liye share hota hai. Naya service generate karte waqt CLI root `.env` ki existing `REDIS_URL` reuse karta hai (prompt par Enter dabane se).

Local host ke liye:

```bash
REDIS_URL=redis://127.0.0.1:6379
```

Docker ke andar `localhost` ka matlab container khud hota hai, laptop nahi. Localhost wale Redis URL ko CLI Docker ke liye `host.docker.internal` bana deta hai:

```bash
# Host par chalne wali services
REDIS_URL=redis://127.0.0.1:6379

# Docker containers ke liye CLI ye value generate karta hai
DOCKER_REDIS_URL=redis://host.docker.internal:6379
```

Agar Upstash jaisa external Redis URL doge to `DOCKER_REDIS_URL` me bhi wahi external URL rehta hai. Docker Compose `DOCKER_REDIS_URL` use karta hai, aur dono set na ho to bundled `redis` container (`redis://redis:6379`) par fall back karta hai.

## Project structure

```text
my-app/
  apps/
    api-gateway/          # public entry point (port 4000)
    services/
      auth-service/       # generated auth service
      orders-service/     # generated orders service
      sales-service/      # generated sales service
  packages/               # shared workspace packages
  scripts/                # dev, stop, health, generate scripts
  service-registry.json   # services, ports, routes, databases
  docker-compose.yml      # Docker stack
  package.json            # workspace scripts and dependencies
  .env                    # local URLs and secrets (never commit)
```

- `apps/api-gateway`: yehi public HTTP entry point hai. Gateway `/api/v1/<service>` requests ko us service par proxy karta hai; aapka business code normally services me hota hai.
- `apps/services/<name>-service`: har generated service ka apna folder. Aap apna code yaha `src/routes`, `src/controllers`, `src/services`, aur `src/models` (ya `prisma/schema.prisma`) me likhte ho.
- `packages`: shared internal packages (config, logger, errors, shared-types, database, http-client, messaging, security, telemetry, aur project-local CLI).
- `scripts`: project process management (`dev-all`, `stop-all`), health check, aur service generation scripts; inko normally edit nahi karna padta.
- `service-registry.json`: source of truth hai ports, routes, aur database names ke liye; CLI isko automatically update karta hai.
- `.env`: root environment values aur secrets. Ise git me commit mat karo.

## Commands

Command line help:

```bash
microservice-create --help
microservice-create create --help
microservice-create generate --help
```

Root commands (`--help` ke hisaab se):

| Command                  | Kya karta hai                                                                                                                                               |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create [name]`          | Naya microservices project banata hai (gateway, shared packages, scripts, registry, Compose, CLI).                                                          |
| `generate [type] <name>` | Service, module, controller, repository, validator, middleware, test, ya database config generate karta hai; `generate remove ...` se remove bhi karta hai. |
| `list`                   | Registered services list karta hai (port, route, database ke saath).                                                                                        |
| `info [name]`            | Bina name ke project summary; name ke saath us service ki details dikhata hai.                                                                              |
| `dev [service...]`       | Bina arguments poora development stack foreground me chalata hai; names dene par sirf wahi services chalte hain. Ctrl+C se gracefully stop hota hai.        |
| `stop`                   | Tracked development stack ko stop karta hai aur bache hue service ports report karta hai.                                                                   |
| `status`                 | Batata hai tracked runner alive hai ya nahi aur kaunse service ports par listener hai.                                                                      |
| `build`                  | Workspace build karta hai, ya `--workspace <package>` se ek package build karta hai.                                                                        |
| `test`                   | Workspace tests chalata hai, ya `--workspace <package>` se ek package ke tests chalata hai.                                                                 |
| `validate`               | Root ke `lint`, `format:check`, aur `typecheck` scripts chalata hai; missing scripts skip karta hai, tests nahi chalata.                                    |
| `doctor`                 | Node/npm versions, service registry, service directories, ports, dependencies, root scripts, aur env files check karta hai.                                 |

Global options:

| Option          | Kya karta hai                |
| --------------- | ---------------------------- |
| `-h, --help`    | Help dikhata hai.            |
| `-v, --version` | CLI version print karta hai. |

`list`, `info`, `status`, aur `doctor` ke paas `--json` option hai.

### `create` options

| Option                       | Kya karta hai                                            |
| ---------------------------- | -------------------------------------------------------- |
| `--dir <path>`               | Target directory set karta hai (default `./<name>`).     |
| `--install` / `--no-install` | Dependencies install karta hai ya skip karta hai.        |
| `--git` / `--no-git`         | Git repository initialize karta hai ya skip karta hai.   |
| `--yes`                      | Defaults accept karta hai.                               |
| `--dry-run`                  | Files likhe bina plan print karta hai.                   |
| `--mongodb-uri <url>`        | MongoDB URL `.env` me likhta hai (prompt skip).          |
| `--database-url <url>`       | PostgreSQL URL `.env` me likhta hai (prompt skip).       |
| `--redis-url <url>`          | Redis URL `.env` me likhta hai (prompt skip).            |
| `--skip-env-prompt`          | URL prompts skip karke localhost defaults use karta hai. |

### `generate` options

| Option                             | Kya karta hai                                                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `--service <service>`              | `module`, `controller`, `repository`, `validator`, `middleware`, ya `test` ke liye target service batata hai.             |
| `--port <number>`                  | Service ke liye specific port deta hai (sirf service generation me).                                                      |
| `--db <mongodb\|prisma>`           | Service ka database choose karta hai: `mongodb` (Mongoose) ya `prisma` (PostgreSQL). Na do to interactively poochhta hai. |
| `--dev-expose` / `--no-dev-expose` | Dev Compose file me port publish karta hai ya nahi (default publish).                                                     |
| `--verify` / `--no-verify`         | Generate ke baad install, typecheck, aur tests chalata hai ya skip karta hai.                                             |
| `--dry-run`                        | Files change kiye bina plan print karta hai.                                                                              |
| `--mongodb-uri <url>`              | MongoDB URL `.env` me likhta hai (prompt skip).                                                                           |
| `--database-url <url>`             | PostgreSQL URL `.env` me likhta hai (prompt skip).                                                                        |
| `--redis-url <url>`                | Redis URL `.env` me likhta hai (prompt skip).                                                                             |
| `--skip-env-prompt`                | URL prompts skip karke existing ya default values use karta hai.                                                          |

`generate` ke artifact types: `module`, `controller`, `repository`, `validator`, `middleware`, `test` (in sab me `--service <service>` dena padta hai), `database <service>`, aur `remove <type> <name>` (jaise `remove service orders`).

Example:

```bash
microservice-create generate service orders --db prisma --port 4005
microservice-create generate module invoice --service orders
microservice-create generate remove module invoice --service orders --dry-run
```

## Docker

Project root me:

```bash
docker compose up --build
```

Isse kya hota hai:

- Gateway aur sab generated services ke Docker images build hote hain.
- Compose project ke built-in `mongo`, `postgres`, aur `redis` containers start karta hai aur unke healthchecks ka wait karta hai.
- Gateway host par port `4000` par publish hota hai; generated services Compose network ke andar internal rehte hain.
- Prisma wali services start hone se pehle `npx prisma migrate deploy` chala deti hain.

Useful Docker commands:

```bash
docker compose up --build
docker compose logs -f
docker compose down
docker compose config
```

Root npm scripts me bhi ye shortcuts hain: `npm run docker:up` (`docker compose up --build`), `npm run docker:logs`, `npm run docker:down`, `npm run docker:dev` (dev override compose file ke saath), aur `npm run docker:config`.

### Env kaha se aata hai

Docker Compose project root ke `.env` se variables substitute karta hai. `.env` image ke andar bake nahi hota (`.dockerignore` me env files ignored hain).

- **Redis**: Compose `${DOCKER_REDIS_URL:-${REDIS_URL:-redis://redis:6379}}` use karta hai. Localhost wale URL ke liye CLI `DOCKER_REDIS_URL` ko `host.docker.internal` bana deta hai; external URL waisa hi rehta hai.
- **Database**: generated service `${DOCKER_MONGODB_URI_<SERVICE>:-mongodb://mongo:27017/<db>}` ya `${DOCKER_DATABASE_URL_<SERVICE>:-postgresql://postgres:postgres@postgres:5432/<db>?schema=public}` use karta hai. Override set na ho to project ka built-in `mongo`/`postgres` container use hota hai.
- **Auth**: auth service ko root `.env` me `JWT_SECRET` chahiye. `create` ise random generate karta hai; missing ho to Compose error deta hai.

### External database ke saath Docker

Bahar ka database (Atlas, Neon) Docker me use karna ho to root `.env` me us service ka Docker override do:

```bash
# Example keys for my-app services
DOCKER_DATABASE_URL_ORDERS="postgresql://user:password@neon-host/my_app_orders?sslmode=require"
DOCKER_MONGODB_URI_SALES="mongodb+srv://user:password@cluster.mongodb.net/my_app_sales"
```

Phir `docker compose up --build` service ko external database par bhej dega. Docker me local database container hona zaroori nahi hai; Compose file me built-in `mongo`/`postgres` containers hote hain, par app tab bhi external URL hi use karega. Final resolved values check karne ke liye:

```bash
docker compose config
```

## Health check

Project root me sab services ek saath check karo:

```bash
npm run health
```

Ye gateway `/health`, gateway `/ready`, aur har registered service `/health` ko call karta hai aur `OK` ya `FAIL` print karta hai.

Alag-alag URLs (project chal raha ho):

```bash
curl http://localhost:4000/health
curl http://localhost:4000/ready
curl http://localhost:4004/health
curl http://localhost:4005/health
curl http://localhost:4007/health
```

- `http://localhost:4000/health`: gateway ka apna health status.
- `http://localhost:4000/ready`: gateway har registered service ke `/ready` ko check karta hai; sab up hain to `200`, warna `503` with `degraded`.
- Service `/health` (jaise `http://localhost:4004/health`): JSON me `status`, `service`, `database`, `redis` aur uptime fields hote hain. Database aur Redis dono connected hain to `status` `ok` hota hai, warna `degraded`.
- Service `/ready`: database aur Redis ready hain to `200`, warna `503`.
- Ports service generate karte waqt diye gaye `--port` ke hisaab se hote hain; `auth` default example me `4004` hai, `orders` `4005`, `sales` `4007`.

## Common problems aur fixes

### Port already in use

Error aata hai:

```text
Cannot start the development stack because these ports are unavailable:
```

Fix:

```bash
npm run stop:all
microservice-create status
```

Agar koi dusra process port hold kar raha hai to use band karo, ya service ko naya port do:

```bash
microservice-create generate service orders --db prisma --port 4006
```

### Redis connect nahi ho raha

Error:

```text
[ERROR] Redis connection failed, server will not start. Please run Redis on localhost:6379
```

Redis ko `localhost:6379` par chalao (local Redis ya Docker se):

```bash
docker run -d --name redis-dev -p 6379:6379 redis:7
```

Agar Redis kisi dusre host/port par hai, to root `.env` ki `REDIS_URL` sahi karo aur service `.env` ki `REDIS_URL` bhi match karani hogi. Docker me chalane ke liye `DOCKER_REDIS_URL` check karo.

### Database missing ya database error

MongoDB ke liye MongoDB server reachable hona chahiye (local `127.0.0.1:27017` ya Atlas) aur root/service `.env` ka `MONGODB_URI` sahi hona chahiye.

PostgreSQL/Prisma me `Database my_app_orders does not exist` ya table missing error aaye to database banao aur schema apply karo:

```sql
CREATE DATABASE my_app_orders;
```

```bash
psql "postgresql://postgres:postgres@127.0.0.1:5432/postgres" -c "CREATE DATABASE my_app_orders;"
npx prisma db push --schema=apps/services/orders-service/prisma/schema.prisma
```

Docker Postgres me database banane ke liye:

```bash
docker compose exec postgres psql -U postgres -c "CREATE DATABASE my_app_orders;"
```

URL me port aur password verify karo; Postgres `5433` par mapped ho to URL me `5433` use karo.

### Node version purana hai

Check karo:

```bash
node -v
npm -v
```

`node -v` `v22.15.0` se kam hai to Node 22 LTS (`>=22.15.0`) install karo. Node 20 supported nahi hai; upgrade ke baad terminal restart karke project root me `npm install` dobara chalao. Workspace ki overall health `npm run doctor` (ya `microservice-create doctor`) se bhi check kar sakte ho.

## Links

- GitHub repository: https://github.com/sharmasatyam121104-devloper/microservice-create
- Documentation: https://github.com/sharmasatyam121104-devloper/microservice-create/blob/main/docs/index.html
- Issues: https://github.com/sharmasatyam121104-devloper/microservice-create/issues
