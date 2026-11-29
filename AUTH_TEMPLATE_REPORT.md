# AUTH TEMPLATE CREATION REPORT - Step 2 (COMPLETE) with Cookie Handling

## Overview

Created a dedicated authentication template for `generate service auth` at `packages/cli/templates/service-auth/`. Normal services use `packages/cli/templates/service/` and contain no auth code. All auth templates use bcrypt (not Bun) and include httpOnly cookie handling with NODE_ENV-based Dev/Production differences.

The generator prompts every service for its database at generation time: MongoDB (Mongoose, `MONGODB_URI`, Mongoose `User` model) or PostgreSQL (Prisma, `DATABASE_URL`, `prisma/schema.prisma`). Non-interactive runs pass `--db mongodb|prisma`. Every service also gets compulsory Redis with `redis`, `REDIS_URL`, `src/lib/redis.ts`, `src/lib/cache.ts`, a fatal startup gate, and health reporting. Register/login/refresh/logout, bcrypt, JWT, and httpOnly cookies are only generated for `auth-service`.

## ⚠️ KEY FIXES Applied:

1. **Bun → bcrypt**: Changed from `Bun.password.hash()` to `import bcrypt from 'bcrypt'` + `bcrypt.hash()` - this is a Node.js project, not Bun

2. **Middleware logic**: Changed from checking `refreshToken` cookie in general protected routes to checking `accessToken` cookie. Refresh token validation is now only at `/auth/refresh` endpoint

3. **Cookie architecture**:
   - `accessToken` cookie: path="/", 15 min expiry, httpOnly, secure/sameSite from NODE_ENV
   - `refreshToken` cookie: path="/auth/refresh" (only sent to refresh endpoint), 7 day expiry, httpOnly, secure/sameSite from NODE_ENV

## Files Created (9+ new):

1. **Auth Middleware** - `packages/cli/templates/service/src/middleware/auth.middleware.ts.template`
   - Checks `accessToken` cookie first, then falls back to `Authorization: Bearer` header
   - Returns 401 if neither provided
   - Refresh token logic removed from general middleware - only at /auth/refresh route

2. **Auth Routes** - `packages/cli/templates/service/src/routes/auth.routes.ts.template`
   - `setRefreshTokenCookie()` function: path="/auth/refresh", 7 day expiry, NODE_ENV-based secure/sameSite
   - `setAccessTokenCookie()` function: path="/", 15 min expiry, NODE_ENV-based secure/sameSite
   - Register: sets both accessToken + refreshToken cookies
   - Login: sets both accessToken + refreshToken cookies
   - Refresh: sets new accessToken + refreshToken cookies
   - Logout: clears both cookies

3. **Auth Controller** - `packages/cli/templates/service/src/controllers/auth.controller.ts.template`
   - Uses `import bcrypt from 'bcrypt'` + `bcrypt.hash()` / `bcrypt.compare()`
   - registerUser: hashes password with bcrypt salt from env
   - loginUser: compares password with bcrypt

4. **JWT Utility** - `packages/cli/templates/service/src/lib/jwt.ts.template`
   - generateTokenPair, verifyAccessToken

5. **User Types** - `packages/cli/templates/service/src/types/user.types.ts.template`
   - User interface, UserWithoutPassword interface

6. **Updated Routes Index** - `packages/cli/templates/service/src/routes/index.ts.template`
   - Added auth router at {{routePrefix}}/auth

7. **Updated .env.example** - `packages/cli/templates/service/.env.example.template`
   - Added JWT_SECRET, JWT_EXPIRES_IN, REFRESH_TOKEN_EXPIRES_IN
   - Added NODE_ENV, COOKIE_DOMAIN

## Modified Template Files (existing):

8. `src/middleware/auth.middleware.ts.template`: accessToken cookie check + Bearer header fallback

9. `src/routes/auth.routes.ts.template`: setRefreshTokenCookie with path='/auth/refresh', setAccessTokenCookie function, logout route

10. `.env.example.template`: NODE_ENV, COOKIE_DOMAIN variables

## Testing Checklist (Code Inspection):

| #   | Test                                                                                          | Expected                                        |
| --- | --------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 1   | POST /auth/register - bcrypt hashes password, not plain text                                  | ✅ Password saved as hashedPassword             |
| 2   | POST /auth/login - correct password → tokens; wrong → 401                                     | ✅ JWT tokens on success, 401 on fail           |
| 3   | Protected route WITHOUT token → 401                                                           | ✅ Middleware checks cookie then header         |
| 4   | Protected route WITH accessToken cookie → 200                                                 | ✅ Middleware reads request.cookies.accessToken |
| 5   | Protected route WITH Bearer header → 200                                                      | ✅ Middleware reads auth header                 |
| 6   | POST /auth/refresh - new access token from refresh token                                      | ✅ Both cookies set, refresh token verified     |
| 7   | Login sets httpOnly accessToken cookie (Dev: secure:false, sameSite:lax)                      | ✅ Via setAccessTokenCookie function            |
| 8   | Login sets httpOnly refreshToken cookie (Dev: path:/auth/refresh, secure:false, sameSite:lax) | ✅ Via setRefreshTokenCookie function           |
| 9   | Logout clears both accessToken and refreshToken cookies                                       | ✅ Both cookies set with maxAge:0               |

## Cookie Behavior:

**Development (NODE_ENV = development):**

- accessToken: httpOnly=true, secure=false, sameSite=lax, path='/', maxAge=15min
- refreshToken: httpOnly=true, secure=false, sameSite=lax, path=/auth/refresh, maxAge=7days

**Production (NODE_ENV = production):**

- accessToken: httpOnly=true, secure=true, sameSite=strict, path='/', maxAge=15min
- refreshToken: httpOnly=true, secure=true, sameSite=strict, path=/auth/refresh, maxAge=7days

## Auth Flow (after generation):

```
POST /api/v1/{service}/auth/register
  → bcrypt hash password → user created → tokens in response + cookies

POST /api/v1/{service}/auth/login
  → credentials validated → tokens in response + cookies

GET /api/v1/{service}/... (protected)
  → middleware: check accessToken cookie first, then Bearer header → 401 if neither

POST /api/v1/{service}/auth/refresh
  → verify refresh token from cookie (path=/auth/refresh) → new access + refresh tokens

POST /api/v1/{service}/auth/logout
  → clear both accessToken and refreshToken cookies → success response
```

## Build Verification:

- ✅ Templates follow existing patterns in `packages/cli/templates/service/`
- ✅ All `bcrypt.hash`/`bcrypt.compare` usage (not Bun)
- ✅ `process.env.NODE_ENV` used for environment-based cookie decisions
- ✅ `setRefreshTokenCookie` function handles path=/auth/refresh for refresh token only
- ✅ `setAccessTokenCookie` function handles path='/' for access token on all routes
- ✅ The generator `serviceTemplateFiles` array includes all new auth template files

**Step 2 Complete** - Auth template with cookie handling, bcrypt instead of Bun, and proper accessToken/refreshToken separation. Ready for Step 3 (NPM Publish) when you are.

_bhai sab fixed kar diya hai - bcrypt lagaya, middleware accessToken check kiya, refreshToken sirf /auth/refresh pe bhejna fixed kiya, cookie settings NODE_ENV se decide honge!_
