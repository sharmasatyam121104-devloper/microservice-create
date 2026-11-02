import type { Request, Response } from "express";
import { createProxyMiddleware } from "http-proxy-middleware";
import type { Logger } from "@microservice-scapfold/logger";

export interface ServiceProxyOptions {
  serviceName: string;
  pathPrefix: string;
  target: string;
  timeoutMs: number;
  logger: Logger;
}

function isTimeoutError(error: NodeJS.ErrnoException): boolean {
  return (
    error.code === "ETIMEDOUT" || error.code === "ECONNABORTED" || error.name === "TimeoutError"
  );
}

export function createServiceProxy(options: ServiceProxyOptions) {
  return createProxyMiddleware<Request, Response>({
    target: options.target,
    changeOrigin: true,
    proxyTimeout: options.timeoutMs,
    timeout: options.timeoutMs,
    pathFilter(pathname) {
      return pathname === options.pathPrefix || pathname.startsWith(`${options.pathPrefix}/`);
    },
    on: {
      proxyReq(proxyRequest, request) {
        proxyRequest.setHeader("x-request-id", request.requestId);
        proxyRequest.setHeader("x-correlation-id", request.correlationId);
        proxyRequest.setHeader("x-forwarded-by", "api-gateway");
      },
      error(error, request, response) {
        const proxyError = error as NodeJS.ErrnoException;
        const requestId = request.requestId ?? "unknown";
        const timedOut = isTimeoutError(proxyError);

        options.logger.error(
          {
            err: proxyError,
            service: options.serviceName,
            target: options.target,
            requestId,
          },
          "Downstream service request failed",
        );

        if (!("writeHead" in response)) {
          return;
        }

        if (response.headersSent) {
          return;
        }

        const statusCode = timedOut ? 504 : 502;
        const code = timedOut ? "GATEWAY_TIMEOUT" : "BAD_GATEWAY";
        const message = timedOut
          ? "The downstream service did not respond in time."
          : "The downstream service is unavailable.";

        const body = JSON.stringify({
          error: {
            code,
            message,
            requestId,
          },
        });

        response.writeHead(statusCode, {
          "content-type": "application/json; charset=utf-8",
          "x-request-id": requestId,
        });
        response.end(body);
      },
    },
  });
}
