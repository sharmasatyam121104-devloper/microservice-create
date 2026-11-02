# API Gateway

The API Gateway is the only public HTTP entry point in this project.

## Routes

| Public route        | Downstream service | Downstream URL        |
| ------------------- | ------------------ | --------------------- |
| `/api/v1/auth/*`    | auth-service       | `AUTH_SERVICE_URL`    |
| `/api/v1/users/*`   | user-service       | `USER_SERVICE_URL`    |
| `/api/v1/example/*` | example-service    | `EXAMPLE_SERVICE_URL` |

## Local development

```powershell
npm run dev:gateway
```

Health: `http://localhost:4000/health`

Readiness: `http://localhost:4000/ready`

The gateway does not connect to MongoDB and does not contain business logic.
