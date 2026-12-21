# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
WORKDIR /app

FROM base AS dependencies
COPY package.json package-lock.json ./
# BEGIN WORKSPACE MANIFESTS
COPY apps/api-gateway/package.json apps/api-gateway/package.json
COPY packages/cli/package.json packages/cli/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/errors/package.json packages/errors/package.json
COPY packages/http-client/package.json packages/http-client/package.json
COPY packages/logger/package.json packages/logger/package.json
COPY packages/messaging/package.json packages/messaging/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/telemetry/package.json packages/telemetry/package.json
# END WORKSPACE MANIFESTS
RUN npm ci

FROM dependencies AS build
COPY tsconfig.json ./
COPY packages ./packages
COPY apps/api-gateway ./apps/api-gateway
RUN npm run build:packages
RUN npm run build --workspace @microservice-create/api-gateway

FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=4000
COPY package.json package-lock.json ./
# BEGIN WORKSPACE MANIFESTS
COPY apps/api-gateway/package.json apps/api-gateway/package.json
COPY packages/cli/package.json packages/cli/package.json
COPY packages/config/package.json packages/config/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/errors/package.json packages/errors/package.json
COPY packages/http-client/package.json packages/http-client/package.json
COPY packages/logger/package.json packages/logger/package.json
COPY packages/messaging/package.json packages/messaging/package.json
COPY packages/security/package.json packages/security/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/telemetry/package.json packages/telemetry/package.json
# END WORKSPACE MANIFESTS
RUN npm ci --omit=dev && npm cache clean --force
COPY service-registry.json ./service-registry.json
COPY --from=build /app/packages/shared-types/dist ./packages/shared-types/dist
COPY --from=build /app/packages/config/dist ./packages/config/dist
COPY --from=build /app/packages/errors/dist ./packages/errors/dist
COPY --from=build /app/packages/logger/dist ./packages/logger/dist
COPY --from=build /app/apps/api-gateway/dist ./apps/api-gateway/dist
RUN mkdir -p /app/logs && chown -R node:node /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/health').then((response) => process.exit(response.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "apps/api-gateway/dist/server.js"]
