import type { Express } from "express";
import type { Logger } from "@microservice-scapfold/logger";
import { env } from "../config/env.js";
import { createServiceProxy } from "../proxy/create-service-proxy.js";

export function registerGatewayRoutes(app: Express, logger: Logger): void {
  for (const route of env.serviceRoutes) {
    app.use(
      createServiceProxy({
        serviceName: route.name,
        pathPrefix: route.pathPrefix,
        target: route.target,
        timeoutMs: env.PROXY_TIMEOUT_MS,
        logger,
      }),
    );
  }
}
