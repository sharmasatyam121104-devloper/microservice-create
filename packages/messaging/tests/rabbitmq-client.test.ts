import { describe, expect, it, vi } from "vitest";
import {
  RabbitMqClient,
  createRabbitMqClient,
  type AmqpChannelLike,
  type AmqpConnectFunction,
  type ConsumeInput,
  type MessageEnvelope,
} from "../src/index.js";

interface FakeMessage extends ConsumeInput {
  acked: boolean;
  nacked: boolean;
  requeue?: boolean;
}

function makeMessage(payload: unknown): FakeMessage {
  return {
    content: Buffer.from(JSON.stringify(payload), "utf8"),
    fields: { routingKey: "test" },
    properties: {},
    acked: false,
    nacked: false,
    ack() {
      this.acked = true;
    },
    nack(_all?: boolean, requeue?: boolean) {
      this.nacked = true;
      this.requeue = requeue;
    },
  };
}

interface FakeChannel extends AmqpChannelLike {
  exchanges: Array<{ name: string; type: string }>;
  queues: Array<{ name: string }>;
  bindings: Array<{ queue: string; exchange: string; pattern: string }>;
  published: Array<{
    exchange: string;
    routingKey: string;
    content: Buffer;
    options: Record<string, unknown>;
  }>;
  consumers: Array<{ queue: string; onMessage: (message: ConsumeInput | null) => void }>;
  closed: boolean;
  failNextPublish: number;
}

function createFakeChannel(): FakeChannel {
  const channel: FakeChannel = {
    exchanges: [],
    queues: [],
    bindings: [],
    published: [],
    consumers: [],
    closed: false,
    failNextPublish: 0,
    async assertExchange(name, type) {
      channel.exchanges.push({ name, type });
      return {};
    },
    async assertQueue(name) {
      channel.queues.push({ name });
      return { queue: name };
    },
    async bindQueue(queue, exchange, pattern) {
      channel.bindings.push({ queue, exchange, pattern });
    },
    publish(exchange, routingKey, content, options) {
      if (channel.failNextPublish > 0) {
        channel.failNextPublish -= 1;
        throw new Error("channel closed");
      }
      channel.published.push({ exchange, routingKey, content, options: options ?? {} });
      return true;
    },
    async consume(queue, onMessage) {
      channel.consumers.push({ queue, onMessage });
      return { consumerTag: `tag-${String(channel.consumers.length)}` };
    },
    async close() {
      channel.closed = true;
    },
  };
  return channel;
}

interface FakeConnection {
  channel: FakeChannel;
  closed: boolean;
  createChannelCalls: number;
}

function createFakeConnect(options: { failTimes?: number } = {}): {
  connect: AmqpConnectFunction;
  connections: FakeConnection[];
  channel: FakeChannel;
} {
  const connections: FakeConnection[] = [];
  const channel = createFakeChannel();
  let failures = options.failTimes ?? 0;

  const connect: AmqpConnectFunction = async () => {
    if (failures > 0) {
      failures -= 1;
      throw new Error("ECONNREFUSED");
    }

    const connection: FakeConnection = {
      channel,
      closed: false,
      createChannelCalls: 0,
      async createChannel() {
        connection.createChannelCalls += 1;
        return channel;
      },
      async close() {
        connection.closed = true;
      },
    };
    connections.push(connection);
    return connection;
  };

  return { connect, connections, channel };
}

const neverSleep = async (): Promise<void> => undefined;

describe("RabbitMqClient construction", () => {
  it("rejects an empty URL", () => {
    expect(() => new RabbitMqClient({ url: "  " })).toThrow("url must be a non-empty AMQP URL.");
  });

  it("creates a client through the factory", () => {
    const client = createRabbitMqClient({ url: "amqp://localhost" });
    expect(client).toBeInstanceOf(RabbitMqClient);
    expect(client.isConnected()).toBe(false);
  });
});

describe("RabbitMqClient connect", () => {
  it("connects once and asserts the topic exchange", async () => {
    const { connect, connections, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    await client.connect();
    await client.connect();

    expect(connections).toHaveLength(1);
    expect(channel.exchanges).toEqual([{ name: "microservice-create.events", type: "topic" }]);
    expect(client.isConnected()).toBe(true);
  });

  it("uses a custom exchange name", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({
      url: "amqp://localhost",
      exchange: "custom.events",
      connect,
      sleep: neverSleep,
    });

    await client.connect();
    expect(channel.exchanges).toEqual([{ name: "custom.events", type: "topic" }]);
  });

  it("retries the connection with backoff before succeeding", async () => {
    const { connect, channel } = createFakeConnect({ failTimes: 2 });
    const sleeps: number[] = [];
    const client = new RabbitMqClient({
      url: "amqp://localhost",
      connect,
      maxRetries: 5,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    await client.connect();

    expect(sleeps).toEqual([1000, 2000]);
    expect(channel.exchanges).toHaveLength(1);
  });

  it("gives up after maxRetries and rethrows", async () => {
    const { connect } = createFakeConnect({ failTimes: 10 });
    const client = new RabbitMqClient({
      url: "amqp://localhost",
      connect,
      maxRetries: 2,
      sleep: neverSleep,
    });

    await expect(client.connect()).rejects.toThrow("ECONNREFUSED");
    expect(client.isConnected()).toBe(false);
  });
});

describe("RabbitMqClient publish", () => {
  it("publishes a JSON envelope with metadata", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({
      url: "amqp://localhost",
      connect,
      sleep: neverSleep,
      generateId: () => "fixed-id",
      now: () => new Date("2026-01-01T00:00:00.000Z"),
    });

    const envelope = await client.publish({
      type: "user.created",
      payload: { id: 7 },
      correlationId: "corr-1",
    });

    expect(envelope).toEqual({
      id: "fixed-id",
      type: "user.created",
      timestamp: "2026-01-01T00:00:00.000Z",
      correlationId: "corr-1",
      payload: { id: 7 },
    });

    expect(channel.published).toHaveLength(1);
    const record = channel.published[0]!;
    expect(record.exchange).toBe("microservice-create.events");
    expect(record.routingKey).toBe("user.created");
    expect(record.options.contentType).toBe("application/json");
    expect(record.options.messageId).toBe("fixed-id");
    expect(record.options.persistent).toBe(true);

    const parsed = JSON.parse(record.content.toString("utf8")) as MessageEnvelope;
    expect(parsed.payload).toEqual({ id: 7 });
  });

  it("uses an explicit routing key when provided", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    await client.publish({ type: "order.placed", payload: {}, routingKey: "orders.eu" });
    expect(channel.published[0]?.routingKey).toBe("orders.eu");
  });

  it("connects lazily on first publish", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    expect(client.isConnected()).toBe(false);
    await client.publish({ type: "x.y", payload: 1 });

    expect(client.isConnected()).toBe(true);
    expect(channel.published).toHaveLength(1);
  });

  it("reconnects and retries once when a publish throws", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    await client.connect();
    channel.failNextPublish = 1;

    const envelope = await client.publish({ type: "x.y", payload: 1 });

    expect(envelope.type).toBe("x.y");
    expect(channel.published).toHaveLength(1);
  });

  it("rejects publishing after close", async () => {
    const { connect } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    await client.connect();
    await client.close();

    await expect(client.publish({ type: "x.y", payload: 1 })).rejects.toThrow("Client is closed");
  });
});

describe("RabbitMqClient subscribe", () => {
  it("binds a queue and registers a consumer", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    const result = await client.subscribe(
      { queue: "user-service", bindingKey: "user.#" },
      () => undefined,
    );

    expect(result.consumerTag).toBe("tag-1");
    expect(channel.queues).toEqual([{ name: "user-service" }]);
    expect(channel.bindings).toEqual([
      { queue: "user-service", exchange: "microservice-create.events", pattern: "user.#" },
    ]);
    expect(channel.consumers).toHaveLength(1);
  });

  it("delivers parsed envelopes and acks on handler success", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    const handler = vi.fn();
    await client.subscribe({ queue: "q", bindingKey: "#" }, handler);

    const message = makeMessage({
      id: "m-1",
      type: "user.created",
      timestamp: "2026-01-01T00:00:00.000Z",
      payload: { name: "Ada" },
    });

    channel.consumers[0]?.onMessage(message);
    await vi.waitFor(() => {
      expect(handler).toHaveBeenCalled();
    });

    const [envelope] = handler.mock.calls[0] ?? [];
    expect(envelope).toMatchObject({ id: "m-1", type: "user.created" });
    expect(message.acked).toBe(true);
    expect(message.nacked).toBe(false);
  });

  it("nacks without requeue when the handler throws", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const failingClient = new RabbitMqClient({
      url: "amqp://localhost",
      connect,
      sleep: neverSleep,
      logger,
    });

    await failingClient.subscribe({ queue: "q", bindingKey: "#" }, () => {
      throw new Error("handler blew up");
    });

    const message = makeMessage({ id: "m-2", type: "x.y", payload: null });
    channel.consumers[0]?.onMessage(message);

    await vi.waitFor(() => {
      expect(message.nacked).toBe(true);
    });

    expect(message.requeue).toBe(false);
    expect(message.acked).toBe(false);
    expect(logger.error).toHaveBeenCalled();
    void client;
  });

  it("requeues failed messages when configured", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    await client.subscribe({ queue: "q", bindingKey: "#", requeueOnError: true }, () => {
      throw new Error("nope");
    });

    const message = makeMessage({ id: "m-3", type: "x.y", payload: null });
    channel.consumers[0]?.onMessage(message);

    await vi.waitFor(() => {
      expect(message.nacked).toBe(true);
    });
    expect(message.requeue).toBe(true);
  });

  it("nacks invalid JSON without crashing", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });
    const handler = vi.fn();

    await client.subscribe({ queue: "q", bindingKey: "#" }, handler);

    const message = makeMessage({});
    message.content = Buffer.from("{not json", "utf8");

    channel.consumers[0]?.onMessage(message);

    await vi.waitFor(() => {
      expect(message.nacked).toBe(true);
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("nacks envelopes missing required fields", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });
    const handler = vi.fn();

    await client.subscribe({ queue: "q", bindingKey: "#" }, handler);

    const message = makeMessage({ type: 123 });
    channel.consumers[0]?.onMessage(message);

    await vi.waitFor(() => {
      expect(message.nacked).toBe(true);
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("ignores null deliveries (consumer cancel)", async () => {
    const { connect, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });
    const handler = vi.fn();

    await client.subscribe({ queue: "q", bindingKey: "#" }, handler);
    channel.consumers[0]?.onMessage(null);

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("RabbitMqClient close", () => {
  it("closes the channel and connection once", async () => {
    const { connect, connections, channel } = createFakeConnect();
    const client = new RabbitMqClient({ url: "amqp://localhost", connect, sleep: neverSleep });

    await client.connect();
    await client.close();
    await client.close();

    expect(channel.closed).toBe(true);
    expect(connections[0]?.closed).toBe(true);
    expect(client.isConnected()).toBe(false);
  });

  it("tolerates close errors on the channel", async () => {
    const { connect, connections, channel } = createFakeConnect();
    channel.close = async () => {
      throw new Error("already closed");
    };

    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const client = new RabbitMqClient({
      url: "amqp://localhost",
      connect,
      sleep: neverSleep,
      logger,
    });

    await client.connect();
    await client.close();

    expect(connections[0]?.closed).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ error: expect.stringContaining("already closed") }),
      "failed to close channel",
    );
  });
});
