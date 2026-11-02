# Example Service

Owns the `microservice_scapfold_example` database and the `example_items`
collection. Use this service as a working reference when adding a new
database-backed service.

## Endpoints

- `GET /health`
- `GET /ready` (checks MongoDB connectivity)
- `POST /api/v1/example/items`
- `GET /api/v1/example/items?limit=20&offset=0`
- `GET /api/v1/example/items/:id`

## Local development

```powershell
docker compose up -d mongo
npm run dev:example
```
