export interface ApiSuccessResponse<T> {
  data: T;
}

export interface ApiErrorDetails {
  [key: string]: unknown;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
  requestId: string;
}

export interface ApiErrorResponse {
  error: ApiErrorBody;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  uptimeSeconds: number;
  timestamp: string;
  database: string;
  redis: string;
}

export interface ReadinessDependency {
  name: string;
  status: "up" | "down";
  statusCode?: number;
}

export interface GatewayReadinessResponse {
  status: "ok" | "degraded";
  service: string;
  timestamp: string;
  dependencies: ReadinessDependency[];
}

export interface RequestContext {
  requestId: string;
  correlationId: string;
}
