import {
  CircuitBreaker,
  CircuitOpenError,
  type CircuitBreakerOptions,
  type CircuitSnapshot,
} from "./circuit-breaker.js";
import {
  computeBackoffMs,
  isIdempotentMethod,
  isRetryableStatus,
  resolveRetryPolicy,
  type RetryPolicyOptions,
} from "./retry.js";

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}>;

export interface ServiceClientOptions {
  readonly baseUrl: string;
  readonly serviceName?: string;
  readonly timeoutMs?: number;
  readonly defaultHeaders?: Record<string, string>;
  readonly retry?: RetryPolicyOptions;
  readonly circuitBreaker?: CircuitBreakerOptions;
  /** Only retry non-idempotent methods (POST/PATCH/PUT/DELETE) when true. Default: false. */
  readonly retryNonIdempotent?: boolean;
  readonly fetch?: FetchLike;
  readonly sleep?: (milliseconds: number) => Promise<void>;
  readonly now?: () => number;
  /** Generates a value for x-request-id when none is supplied. */
  readonly generateRequestId?: () => string;
}

export interface RequestInput {
  readonly method: string;
  readonly path: string;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface ServiceResponse<T = unknown> {
  readonly status: number;
  readonly ok: boolean;
  readonly data: T;
  readonly headers: HeadersLike;
  readonly attempts: number;
}

export interface HeadersLike {
  get(name: string): string | null;
}

export class HttpStatusError extends Error {
  public readonly status: number;
  public readonly body: unknown;

  public constructor(status: number, body: unknown, message: string) {
    super(message);
    this.name = "HttpStatusError";
    this.status = status;
    this.body = body;
  }
}

export class RequestTimeoutError extends Error {
  public constructor(url: string, timeoutMs: number) {
    super(`Request to ${url} timed out after ${String(timeoutMs)}ms.`);
    this.name = "RequestTimeoutError";
  }
}

function defaultGenerateRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }

  return `req-${String(Date.now())}-${String(Math.floor(Math.random() * 1_000_000))}`;
}

/**
 * HTTP client for service-to-service communication with timeouts, retries
 * with exponential backoff, and a circuit breaker.
 */
export class ServiceClient {
  private readonly options: ServiceClientOptions;
  private readonly breaker: CircuitBreaker;
  private readonly fetchImpl: FetchLike;
  private readonly retry: ReturnType<typeof resolveRetryPolicy>;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly now: () => number;
  private readonly generateRequestId: () => string;

  public constructor(options: ServiceClientOptions) {
    if (!/^https?:\/\//.test(options.baseUrl)) {
      throw new Error(`baseUrl must be an http(s) URL, got "${options.baseUrl}".`);
    }

    this.options = options;
    this.breaker = new CircuitBreaker({
      ...(options.circuitBreaker ?? {}),
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    this.fetchImpl = options.fetch ?? (globalThis.fetch as unknown as FetchLike);
    this.retry = resolveRetryPolicy(options.retry ?? {});
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? Date.now;
    this.generateRequestId = options.generateRequestId ?? defaultGenerateRequestId;

    if (typeof this.fetchImpl !== "function") {
      throw new Error("No fetch implementation available; pass options.fetch.");
    }
  }

  public circuitSnapshot(): CircuitSnapshot {
    return this.breaker.snapshot();
  }

  public get<T = unknown>(
    path: string,
    headers?: Record<string, string>,
  ): Promise<ServiceResponse<T>> {
    return this.request<T>({ method: "GET", path, ...(headers ? { headers } : {}) });
  }

  public post<T = unknown>(
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<ServiceResponse<T>> {
    return this.request<T>({ method: "POST", path, body, ...(headers ? { headers } : {}) });
  }

  public put<T = unknown>(
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<ServiceResponse<T>> {
    return this.request<T>({ method: "PUT", path, body, ...(headers ? { headers } : {}) });
  }

  public patch<T = unknown>(
    path: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<ServiceResponse<T>> {
    return this.request<T>({ method: "PATCH", path, body, ...(headers ? { headers } : {}) });
  }

  public delete<T = unknown>(
    path: string,
    headers?: Record<string, string>,
  ): Promise<ServiceResponse<T>> {
    return this.request<T>({ method: "DELETE", path, ...(headers ? { headers } : {}) });
  }

  public async request<T = unknown>(input: RequestInput): Promise<ServiceResponse<T>> {
    const url = this.resolveUrl(input.path);

    if (!this.breaker.tryAcquire()) {
      const snapshot = this.breaker.snapshot();
      throw new CircuitOpenError(
        snapshot.openedAt,
        this.options.circuitBreaker?.resetTimeoutMs ?? 30_000,
        this.now(),
      );
    }

    const retryable = this.options.retryNonIdempotent === true || isIdempotentMethod(input.method);
    const maxAttempts = retryable ? this.retry.maxAttempts : 1;

    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const response = await this.attemptRequest<T>(input, url);

        if (response.ok) {
          this.breaker.recordSuccess();
          return { ...response, attempts: attempt };
        }

        const error = new HttpStatusError(
          response.status,
          response.data,
          `Request to ${url} failed with status ${String(response.status)}.`,
        );

        // Only retryable statuses are worth another attempt; everything else
        // (4xx etc.) fails immediately and counts as a breaker failure.
        if (isRetryableStatus(response.status) && attempt < maxAttempts) {
          lastError = error;
          await this.sleep(
            computeBackoffMs(attempt, this.retry.baseDelayMs, this.retry.maxDelayMs),
          );
          continue;
        }

        throw error;
      } catch (error) {
        if (error instanceof CircuitOpenError) {
          throw error;
        }

        if (error instanceof HttpStatusError) {
          // 4xx client errors are the caller's problem, not the server's:
          // propagate them without counting toward the breaker or retrying.
          if (!isRetryableStatus(error.status)) {
            throw error;
          }

          if (attempt < maxAttempts) {
            lastError = error;
            await this.sleep(
              computeBackoffMs(attempt, this.retry.baseDelayMs, this.retry.maxDelayMs),
            );
            continue;
          }
        } else if (attempt < maxAttempts) {
          // Network errors and timeouts are retried until attempts run out.
          lastError = error;
          await this.sleep(
            computeBackoffMs(attempt, this.retry.baseDelayMs, this.retry.maxDelayMs),
          );
          continue;
        }

        // Exhausted retries (or a non-idempotent request that failed once)
        // trip the breaker.
        this.breaker.recordFailure();
        throw error;
      }
    }

    this.breaker.recordFailure();
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private resolveUrl(path: string): string {
    if (/^https?:\/\//.test(path)) {
      return path;
    }

    const base = this.options.baseUrl.replace(/\/+$/, "");
    const suffix = path.startsWith("/") ? path : `/${path}`;
    return `${base}${suffix}`;
  }

  private async attemptRequest<T>(
    input: RequestInput,
    url: string,
  ): Promise<Omit<ServiceResponse<T>, "attempts">> {
    const timeoutMs = input.timeoutMs ?? this.options.timeoutMs ?? 10_000;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => {
      controller.abort();
    };

    input.signal?.addEventListener("abort", onExternalAbort);

    const headers: Record<string, string> = {
      accept: "application/json",
      "x-request-id": this.generateRequestId(),
      ...(this.options.serviceName !== undefined
        ? { "x-service-name": this.options.serviceName }
        : {}),
      ...this.options.defaultHeaders,
      ...input.headers,
    };

    if (input.body !== undefined) {
      headers["content-type"] = "application/json";
    }

    try {
      const init: Parameters<FetchLike>[1] = {
        method: input.method.toUpperCase(),
        headers,
        signal: controller.signal,
      };

      if (input.body !== undefined) {
        init.body = JSON.stringify(input.body);
      }

      const response = await this.fetchImpl(url, init);
      const text = await response.text();
      let data: unknown = undefined;

      if (text.length > 0) {
        try {
          data = JSON.parse(text);
        } catch {
          data = text;
        }
      }

      return {
        status: response.status,
        ok: response.ok,
        data: data as T,
        headers: response.headers,
      };
    } catch (error) {
      if (controller.signal.aborted && input.signal?.aborted !== true) {
        throw new RequestTimeoutError(url, timeoutMs);
      }

      throw error;
    } finally {
      clearTimeout(timer);
      input.signal?.removeEventListener("abort", onExternalAbort);
    }
  }
}

export function createServiceClient(options: ServiceClientOptions): ServiceClient {
  return new ServiceClient(options);
}
