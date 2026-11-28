import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CircuitOpenError,
  HttpStatusError,
  RequestTimeoutError,
  ServiceClient,
  createServiceClient,
  type FetchLike,
} from "../src/index.js";

function jsonResponse(status: number, body: unknown): Awaited<ReturnType<FetchLike>> {
  const text = body === undefined ? "" : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => text,
    json: async () => body,
  };
}

const neverSleep = async (): Promise<void> => undefined;

describe("ServiceClient construction", () => {
  it("rejects a non-http baseUrl", () => {
    expect(() => new ServiceClient({ baseUrl: "ftp://example.com" })).toThrow(
      "baseUrl must be an http(s) URL",
    );
  });

  it("creates a client through the factory", () => {
    const client = createServiceClient({ baseUrl: "http://localhost:4000" });
    expect(client).toBeInstanceOf(ServiceClient);
    expect(client.circuitSnapshot().state).toBe("closed");
  });
});

describe("ServiceClient requests", () => {
  it("performs a GET and parses the JSON body", async () => {
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(200, { ok: true }));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
    });

    const response = await client.get<{ ok: boolean }>("/health");

    expect(response.status).toBe(200);
    expect(response.data).toEqual({ ok: true });
    expect(response.attempts).toBe(1);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("http://service-a:4001/health");
    expect(init?.method).toBe("GET");
    expect(init?.headers?.["x-request-id"]).toBeTruthy();
    expect(init?.headers?.["accept"]).toBe("application/json");
  });

  it("joins base URL and path without duplicate slashes", async () => {
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(204, undefined));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001/",
      fetch: fetchMock,
      sleep: neverSleep,
    });

    await client.get("/ready");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://service-a:4001/ready");
  });

  it("sends a JSON body and content type for POST", async () => {
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(201, { id: 1 }));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
    });

    const response = await client.post<{ id: number }>("/items", { title: "First" });

    expect(response.status).toBe(201);
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify({ title: "First" }));
    expect(init?.headers?.["content-type"]).toBe("application/json");
  });

  it("propagates custom headers and the service name", async () => {
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(200, {}));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      serviceName: "caller-service",
      fetch: fetchMock,
      sleep: neverSleep,
    });

    await client.get("/x", { authorization: "Bearer token" });

    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.headers?.["x-service-name"]).toBe("caller-service");
    expect(init?.headers?.["authorization"]).toBe("Bearer token");
  });

  it("throws HttpStatusError for non-retryable statuses without retrying", async () => {
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(404, { error: "nope" }));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
    });

    await expect(client.get("/missing")).rejects.toSatisfy((error: unknown) => {
      return error instanceof HttpStatusError && error.status === 404;
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not count 4xx responses toward the circuit breaker", async () => {
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(404, {}));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      circuitBreaker: { failureThreshold: 1 },
    });

    for (let i = 0; i < 5; i += 1) {
      await expect(client.get("/missing")).rejects.toBeInstanceOf(HttpStatusError);
    }

    expect(client.circuitSnapshot().state).toBe("closed");
  });
});

describe("ServiceClient retries", () => {
  it("retries retryable statuses until success", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(jsonResponse(503, {}))
      .mockResolvedValueOnce(jsonResponse(502, {}))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      retry: { maxAttempts: 3 },
    });

    const response = await client.get<{ ok: boolean }>("/flaky");

    expect(response.status).toBe(200);
    expect(response.attempts).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("gives up after maxAttempts and throws the last status error", async () => {
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(503, {}));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      retry: { maxAttempts: 3 },
    });

    await expect(client.get("/down")).rejects.toSatisfy((error: unknown) => {
      return error instanceof HttpStatusError && error.status === 503;
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry POST by default", async () => {
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(503, {}));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      retry: { maxAttempts: 3 },
    });

    await expect(client.post("/items", {})).rejects.toBeInstanceOf(HttpStatusError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries POST when retryNonIdempotent is enabled", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockResolvedValueOnce(jsonResponse(503, {}))
      .mockResolvedValueOnce(jsonResponse(201, { id: 1 }));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      retryNonIdempotent: true,
      retry: { maxAttempts: 2 },
    });

    const response = await client.post("/items", {});
    expect(response.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries network errors and succeeds", async () => {
    const fetchMock = vi
      .fn<FetchLike>()
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      retry: { maxAttempts: 3 },
    });

    const response = await client.get<{ ok: boolean }>("/retry-net");
    expect(response.data).toEqual({ ok: true });
    expect(response.attempts).toBe(2);
  });

  it("sleeps between attempts using the injected sleep function", async () => {
    const sleeps: number[] = [];
    const fetchMock = vi.fn<FetchLike>().mockResolvedValue(jsonResponse(503, {}));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      retry: { maxAttempts: 3, baseDelayMs: 50, maxDelayMs: 10_000 },
    });

    await expect(client.get("/down")).rejects.toBeInstanceOf(HttpStatusError);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[0]).toBeLessThanOrEqual(50);
    expect(sleeps[1]).toBeLessThanOrEqual(100);
  });
});

describe("ServiceClient circuit breaker integration", () => {
  it("opens the breaker after repeated network failures", async () => {
    const fetchMock = vi.fn<FetchLike>().mockRejectedValue(new Error("ECONNREFUSED"));

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      retry: { maxAttempts: 1 },
      circuitBreaker: { failureThreshold: 3, resetTimeoutMs: 60_000 },
    });

    for (let i = 0; i < 3; i += 1) {
      await expect(client.get("/x")).rejects.toThrow("ECONNREFUSED");
    }

    expect(client.circuitSnapshot().state).toBe("open");

    await expect(client.get("/x")).rejects.toBeInstanceOf(CircuitOpenError);
    // Fail-fast: no additional fetch call while open.
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("recovers through a half-open probe after the reset timeout", async () => {
    let now = 0;
    let fail = true;
    const fetchMock = vi.fn<FetchLike>().mockImplementation(async () => {
      if (fail) {
        throw new Error("ECONNREFUSED");
      }
      return jsonResponse(200, { ok: true });
    });

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      now: () => now,
      retry: { maxAttempts: 1 },
      circuitBreaker: {
        failureThreshold: 1,
        resetTimeoutMs: 1000,
        successThreshold: 1,
      },
    });

    await expect(client.get("/x")).rejects.toThrow("ECONNREFUSED");
    expect(client.circuitSnapshot().state).toBe("open");

    await expect(client.get("/x")).rejects.toBeInstanceOf(CircuitOpenError);

    now += 1001;
    fail = false;

    const response = await client.get<{ ok: boolean }>("/x");
    expect(response.status).toBe(200);
    expect(client.circuitSnapshot().state).toBe("closed");
  });
});

describe("ServiceClient timeouts", () => {
  it("aborts the request and throws RequestTimeoutError", async () => {
    const fetchMock = vi.fn<FetchLike>().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      });
    });

    const client = new ServiceClient({
      baseUrl: "http://service-a:4001",
      fetch: fetchMock,
      sleep: neverSleep,
      timeoutMs: 20,
      retry: { maxAttempts: 1 },
    });

    await expect(client.get("/slow")).rejects.toBeInstanceOf(RequestTimeoutError);
  });
});

describe("ServiceClient against a real HTTP server", () => {
  let server: Server;
  const servers: Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const open = servers.pop();
      await new Promise<void>((resolve) => {
        open?.close(() => {
          resolve();
        });
      });
    }
    server?.closeAllConnections?.();
  });

  async function listen(
    handler: (
      req: Parameters<Parameters<Server["on"]>[1]>[0],
      res: Parameters<Parameters<Server["on"]>[1]>[1],
    ) => void,
  ): Promise<string> {
    server = createServer(handler as never);
    servers.push(server);

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });

    const address = server.address();
    const port = typeof address === "object" && address !== null ? address.port : 0;
    return `http://127.0.0.1:${port}`;
  }

  it("fetches real responses end to end", async () => {
    const baseUrl = await listen((req, res) => {
      if (req.url === "/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "ok" }));
        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
    });

    const client = new ServiceClient({ baseUrl, sleep: neverSleep });

    const health = await client.get<{ status: string }>("/health");
    expect(health.status).toBe(200);
    expect(health.data.status).toBe("ok");

    await expect(client.get("/missing")).rejects.toSatisfy((error: unknown) => {
      return error instanceof HttpStatusError && error.status === 404;
    });
  });

  it("retries a flaky endpoint until it succeeds", async () => {
    let calls = 0;
    const baseUrl = await listen((_req, res) => {
      calls += 1;

      if (calls < 3) {
        res.writeHead(503, { "content-type": "application/json" });
        res.end("{}");
        return;
      }

      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ attempts: calls }));
    });

    const client = new ServiceClient({ baseUrl, sleep: neverSleep, retry: { maxAttempts: 4 } });
    const response = await client.get<{ attempts: number }>("/flaky");

    expect(response.status).toBe(200);
    expect(response.data.attempts).toBe(3);
  });
});
