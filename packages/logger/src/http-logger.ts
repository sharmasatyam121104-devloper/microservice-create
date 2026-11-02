import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Logger } from "pino";
import { pinoHttp, type HttpLogger } from "pino-http";

interface RequestWithIds extends IncomingMessage {
  requestId?: string;
  correlationId?: string;
}

const REDACTED_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers.set-cookie",
  "request.headers.authorization",
  "request.headers.cookie",
  "response.headers.set-cookie",
];

export function createHttpLogger(logger: Logger): HttpLogger {
  return pinoHttp({
    logger,
    genReqId(request) {
      const requestWithIds = request as RequestWithIds;
      return requestWithIds.requestId ?? randomUUID();
    },
    customProps(request) {
      const requestWithIds = request as RequestWithIds;

      return {
        requestId: requestWithIds.requestId,
        correlationId: requestWithIds.correlationId,
      };
    },
    customAttributeKeys: {
      req: "request",
      res: "response",
      err: "error",
      responseTime: "durationMs",
    },
    customLogLevel(_request, response, error) {
      if (error || response.statusCode >= 500) {
        return "error";
      }

      if (response.statusCode >= 400) {
        return "warn";
      }

      return "info";
    },
    serializers: {
      req(request) {
        return {
          id: request.id,
          method: request.method,
          url: request.url,
          remoteAddress: request.remoteAddress,
        };
      },
      res(response) {
        return {
          statusCode: response.statusCode,
        };
      },
    },
    redact: {
      paths: REDACTED_PATHS,
      remove: true,
    },
  });
}
