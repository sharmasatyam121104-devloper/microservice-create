# Auth Service

Authentication service foundation. It currently exposes a status endpoint so the
gateway and Docker setup can be verified end to end.

## Endpoints

- `GET /health`
- `GET /ready`
- `GET /api/v1/auth/status`

## Local development

```powershell
npm run dev:auth
```

This service does not own a database yet. Add an `accounts` module, password
hashing, token handling, and secure secret management here when authentication is
implemented. See `docs/adding-a-service.md` for the module pattern.
