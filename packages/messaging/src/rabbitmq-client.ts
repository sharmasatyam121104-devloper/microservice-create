import { randomUUID } from "node:crypto";
import {
  DEFAULT_EXCHANGE,
  type AmqpChannelLike,
  type AmqpConnectFunction,
  type AmqpConnectionLike,
  type ConsumeInput,
  type MessageEnvelope,
  type MessageHandler,
  type MessagingLogger,
  type PublishOptions,
  type RabbitMqClientOptions,
  type SubscribeOptions,
} from "./types.js";

const noopLogger: MessagingLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

const defaultSleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/**
 * RabbitMQ wrapper with a JSON message envelope, injectable connection for
 * tests, topic exchange publishing, queue subscription with ack/nack, and
 * graceful close.
 */
export class RabbitMqClient {
  private readonly options: RabbitMqClientOptions;
  private readonly logger: MessagingLogger;
  private readonly exchange: string;
  private readonly sleep: (milliseconds: number) => Promise<void>;
  private readonly generateId: () => string;
  private readonly now: () => Date;

  private connection: AmqpConnectionLike | undefined;
  private channel: AmqpChannelLike | undefined;
  private connectionPromise: Promise<AmqpChannelLike> | undefined;
  private consumerTags: string[] = [];
  private closed = false;

  public constructor(options: RabbitMqClientOptions) {
    if (options.url.trim().length === 0) {
      throw new Error("url must be a non-empty AMQP URL.");
    }

    this.options = options;
    this.logger = options.logger ?? noopLogger;
    this.exchange = options.exchange ?? DEFAULT_EXCHANGE;
    this.sleep = options.sleep ?? defaultSleep;
    this.generateId = options.generateId ?? randomUUID;
    this.now = options.now ?? (() => new Date());
  }

  public isConnected(): boolean {
    return this.channel !== undefined && !this.closed;
  }

  /** Connects (once, memoized) and ensures the topic exchange exists. */
  public async connect(): Promise<void> {
    await this.ensureChannel();
  }

  /**
   * Publishes a JSON envelope to the topic exchange.
   * Retries the connection on failure before giving up.
   */
  public async publish<T = unknown>(options: PublishOptions): Promise<MessageEnvelope<T>> {
    const channel = await this.ensureChannel();

    const envelope: MessageEnvelope<T> = {
      id: this.generateId(),
      type: options.type,
      timestamp: this.now().toISOString(),
      ...(options.correlationId !== undefined ? { correlationId: options.correlationId } : {}),
      payload: options.payload as T,
    };

    const content = Buffer.from(JSON.stringify(envelope), "utf8");
    const routingKey = options.routingKey ?? options.type;

    await this.runWithRetry("publish", () => {
      channel.publish(this.exchange, routingKey, content, {
        contentType: options.contentType ?? "application/json",
        messageId: envelope.id,
        timestamp: Date.now(),
        ...(options.correlationId !== undefined ? { correlationId: options.correlationId } : {}),
        persistent: true,
      });
    });

    this.logger.info(
      { messageId: envelope.id, type: envelope.type, routingKey },
      "message published",
    );

    return envelope;
  }

  /**
   * Binds a queue to the topic exchange and starts consuming.
   * Handler errors cause a nack (requeue configurable, default false).
   */
  public async subscribe<T = unknown>(
    options: SubscribeOptions,
    handler: MessageHandler<T>,
  ): Promise<{ consumerTag: string }> {
    const channel = await this.ensureChannel();
    const exchange = options.exchange ?? this.exchange;

    await channel.assertExchange(exchange, "topic", { durable: true });

    const { queue } = await channel.assertQueue(options.queue, { durable: true });
    await channel.bindQueue(queue, exchange, options.bindingKey);

    const result = await channel.consume(
      queue,
      (message) => {
        void this.deliver(message, handler, options);
      },
      { noAck: false },
    );

    const consumerTag = result?.consumerTag ?? "";
    this.consumerTags.push(consumerTag);

    this.logger.info(
      { queue, bindingKey: options.bindingKey, consumerTag },
      "subscription started",
    );

    return { consumerTag };
  }

  /** Stops all consumers and closes channel + connection. */
  public async close(): Promise<void> {
    if (this.closed) {
      return;
    }

    this.closed = true;
    const channel = this.channel;
    const connection = this.connection;

    this.channel = undefined;
    this.connection = undefined;
    this.connectionPromise = undefined;
    this.consumerTags = [];

    try {
      await channel?.close();
    } catch (error) {
      this.logger.warn({ error: String(error) }, "failed to close channel");
    }

    try {
      await connection?.close();
    } catch (error) {
      this.logger.warn({ error: String(error) }, "failed to close connection");
    }

    this.logger.info({}, "messaging client closed");
  }

  private async deliver<T>(
    message: ConsumeInput | null,
    handler: MessageHandler<T>,
    options: SubscribeOptions,
  ): Promise<void> {
    if (message === null) {
      return;
    }

    try {
      const envelope = this.parse<T>(message.content);
      await handler(envelope, message);
      message.ack();
    } catch (error) {
      this.logger.error({ error: String(error), queue: options.queue }, "message handler failed");
      message.nack(false, options.requeueOnError === true);
    }
  }

  private parse<T>(content: Buffer): MessageEnvelope<T> {
    let parsed: unknown;

    try {
      parsed = JSON.parse(content.toString("utf8"));
    } catch {
      throw new Error("Message content is not valid JSON.");
    }

    const envelope = parsed as MessageEnvelope<T>;

    if (
      typeof envelope !== "object" ||
      envelope === null ||
      typeof envelope.id !== "string" ||
      typeof envelope.type !== "string"
    ) {
      throw new Error("Message envelope must contain string id and type fields.");
    }

    return envelope;
  }

  private async ensureChannel(): Promise<AmqpChannelLike> {
    if (this.closed) {
      throw new Error("Client is closed; create a new instance to publish.");
    }

    if (this.channel !== undefined) {
      return this.channel;
    }

    if (this.connectionPromise === undefined) {
      this.connectionPromise = this.openConnection();
    }

    try {
      this.channel = await this.connectionPromise;
      return this.channel;
    } catch (error) {
      this.connectionPromise = undefined;
      throw error;
    }
  }

  private async openConnection(): Promise<AmqpChannelLike> {
    const connect = await this.resolveConnect();

    const maxRetries = Math.max(0, this.options.maxRetries ?? 5);
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        const connection = await connect(this.options.url);

        this.connection = connection;
        const channel = await connection.createChannel();
        await channel.assertExchange(this.exchange, "topic", { durable: true });

        this.logger.info({ exchange: this.exchange }, "messaging connected");
        return channel;
      } catch (error) {
        lastError = error;
        this.connection = undefined;

        if (attempt < maxRetries) {
          const backoff = Math.min(1000 * 2 ** attempt, 8000);
          this.logger.warn(
            { attempt: attempt + 1, backoff, error: String(error) },
            "messaging connection failed, retrying",
          );
          await this.sleep(backoff);
        }
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(`Failed to connect to ${this.options.url}: ${String(lastError)}`);
  }

  private async resolveConnect(): Promise<AmqpConnectFunction> {
    if (this.options.connect !== undefined) {
      return this.options.connect;
    }

    const amqplib = await import("amqplib");
    return async (url: string) => {
      const connection = await amqplib.connect(url);
      return connection as unknown as AmqpConnectionLike;
    };
  }

  private async runWithRetry(label: string, operation: () => void): Promise<void> {
    try {
      operation();
    } catch (error) {
      this.logger.warn({ label, error: String(error) }, "operation failed, reconnecting");
      this.channel = undefined;
      this.connectionPromise = undefined;
      try {
        await this.connection?.close();
      } catch {
        /* the old connection is being discarded anyway */
      }
      this.connection = undefined;

      await this.ensureChannel();
      operation();
    }
  }
}

/** Creates a RabbitMQ client. */
export function createRabbitMqClient(options: RabbitMqClientOptions): RabbitMqClient {
  return new RabbitMqClient(options);
}
