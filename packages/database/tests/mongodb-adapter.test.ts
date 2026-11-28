import { describe, expect, it, vi } from "vitest";
import { MongodbAdapter, type MongooseLike } from "../src/mongodb-adapter.js";

interface FakeMongoose extends MongooseLike {
  failFirstAttempts: number;
  attempts: number;
  emit(event: string, ...args: unknown[]): void;
}

function createFakeMongoose(options: { failAttempts?: number } = {}): FakeMongoose {
  let readyState = 0;
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();

  const fake: FakeMongoose = {
    failFirstAttempts: options.failAttempts ?? 0,
    attempts: 0,
    emit(event, ...args) {
      for (const listener of listeners.get(event) ?? []) {
        listener(...args);
      }
    },
    connection: {
      get readyState() {
        return readyState;
      },
      get name() {
        return readyState === 1 ? "fake_db" : "";
      },
      on(event: string, listener: (...args: unknown[]) => void) {
        const existing = listeners.get(event) ?? [];
        existing.push(listener);
        listeners.set(event, existing);
        return fake.connection;
      },
    },
    async connect() {
      fake.attempts += 1;

      if (fake.attempts <= fake.failFirstAttempts) {
        throw new Error("connection refused");
      }

      readyState = 1;
      return fake;
    },
    async disconnect() {
      readyState = 0;
    },
  };

  return fake;
}

describe("MongodbAdapter", () => {
  it("connects on the first attempt and reports connected status", async () => {
    const driver = createFakeMongoose();
    const adapter = new MongodbAdapter({ uri: "mongodb://localhost/test", mongoose: driver });

    expect(adapter.isConnected()).toBe(false);
    expect(adapter.status().state).toBe("disconnected");

    await adapter.connect();

    expect(adapter.isConnected()).toBe(true);
    expect(adapter.status()).toEqual({ engine: "mongodb", state: "connected" });
  });

  it("retries failed attempts before succeeding", async () => {
    const driver = createFakeMongoose({ failAttempts: 2 });
    const adapter = new MongodbAdapter({
      uri: "mongodb://localhost/test",
      mongoose: driver,
      maxRetries: 5,
      sleep: async () => undefined,
    });

    await adapter.connect();

    expect(driver.attempts).toBe(3);
    expect(adapter.isConnected()).toBe(true);
  });

  it("throws and records an error status when all attempts fail", async () => {
    const driver = createFakeMongoose({ failAttempts: Number.POSITIVE_INFINITY });
    const adapter = new MongodbAdapter({
      uri: "mongodb://localhost/test",
      mongoose: driver,
      maxRetries: 1,
      sleep: async () => undefined,
    });

    await expect(adapter.connect()).rejects.toThrow(
      "Could not connect to MongoDB after 2 attempts.",
    );
    expect(adapter.status().state).toBe("error");
    expect(adapter.isConnected()).toBe(false);
  });

  it("disconnects and resets status", async () => {
    const driver = createFakeMongoose();
    const adapter = new MongodbAdapter({ uri: "mongodb://localhost/test", mongoose: driver });

    await adapter.connect();
    await adapter.disconnect();

    expect(adapter.isConnected()).toBe(false);
    expect(adapter.status().state).toBe("disconnected");
  });

  it("disconnect is a no-op when never connected", async () => {
    const driver = createFakeMongoose();
    const adapter = new MongodbAdapter({ uri: "mongodb://localhost/test", mongoose: driver });

    await adapter.disconnect();

    expect(adapter.status().state).toBe("disconnected");
  });

  it("exposes the underlying connection handle", async () => {
    const driver = createFakeMongoose();
    const adapter = new MongodbAdapter({ uri: "mongodb://localhost/test", mongoose: driver });

    await adapter.connect();

    expect(adapter.connection.readyState).toBe(1);
  });

  it("logs connection errors from the driver", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const driver = createFakeMongoose();
    const adapter = new MongodbAdapter({
      uri: "mongodb://localhost/test",
      mongoose: driver,
      logger,
    });

    await adapter.connect();
    expect(logger.info).toHaveBeenCalled();

    driver.emit("error", new Error("driver blew up"));
    expect(logger.error).toHaveBeenCalledWith(
      { err: expect.any(Error) },
      "MongoDB connection error",
    );

    driver.emit("disconnected");
    expect(logger.warn).toHaveBeenCalledWith("MongoDB disconnected");
  });
});
