# User Service

Owns the `microservice_scapfold_user` database and the `users` collection.

## Endpoints

- `GET /health`
- `GET /ready` (checks MongoDB connectivity)
- `POST /api/v1/users`
- `GET /api/v1/users?limit=20&offset=0`
- `GET /api/v1/users/:id`

## Local development

Start MongoDB first:

```powershell
docker compose up -d mongo
```

Then run the service:

```powershell
npm run dev:user
```

The service retries MongoDB connections on startup and closes the connection on
`SIGINT` or `SIGTERM`.
