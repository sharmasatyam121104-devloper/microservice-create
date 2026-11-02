export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  public constructor(
    message: string,
    statusCode: number,
    code: string,
    details?: unknown,
    isOperational: boolean = true,
  ) {
    super(message);

    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;

    Error.captureStackTrace(this, new.target);
  }
}

export class BadRequestError extends AppError {
  public constructor(message: string = "The request is invalid.", details?: unknown) {
    super(message, 400, "BAD_REQUEST", details);
  }
}

export class UnauthorizedError extends AppError {
  public constructor(message: string = "Authentication is required.", details?: unknown) {
    super(message, 401, "UNAUTHORIZED", details);
  }
}

export class ForbiddenError extends AppError {
  public constructor(
    message: string = "You do not have permission to do that.",
    details?: unknown,
  ) {
    super(message, 403, "FORBIDDEN", details);
  }
}

export class NotFoundError extends AppError {
  public constructor(message: string = "The requested resource was not found.", details?: unknown) {
    super(message, 404, "NOT_FOUND", details);
  }
}

export class ConflictError extends AppError {
  public constructor(
    message: string = "The request conflicts with existing data.",
    details?: unknown,
  ) {
    super(message, 409, "CONFLICT", details);
  }
}

export class PayloadTooLargeError extends AppError {
  public constructor(message: string = "The request body is too large.", details?: unknown) {
    super(message, 413, "PAYLOAD_TOO_LARGE", details);
  }
}

export class TooManyRequestsError extends AppError {
  public constructor(
    message: string = "Too many requests. Please try again later.",
    details?: unknown,
  ) {
    super(message, 429, "TOO_MANY_REQUESTS", details);
  }
}

export class BadGatewayError extends AppError {
  public constructor(
    message: string = "A downstream service returned an invalid response.",
    details?: unknown,
  ) {
    super(message, 502, "BAD_GATEWAY", details);
  }
}

export class ServiceUnavailableError extends AppError {
  public constructor(
    message: string = "The service is temporarily unavailable.",
    details?: unknown,
  ) {
    super(message, 503, "SERVICE_UNAVAILABLE", details);
  }
}

export class GatewayTimeoutError extends AppError {
  public constructor(
    message: string = "A downstream service did not respond in time.",
    details?: unknown,
  ) {
    super(message, 504, "GATEWAY_TIMEOUT", details);
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
