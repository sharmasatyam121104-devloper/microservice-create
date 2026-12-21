export interface MessageEnvelope<T = unknown> {
  /** Unique message id (UUID). */
  readonly id: string;
  /** Logical event name, for example "user.created". */
  readonly type: string;
  /** ISO-8601 timestamp. */
  readonly timestamp: string;
  /** Correlation id shared across services for tracing. */
  readonly correlationId?: string;
  /** Message payload. */
  readonly payload: T;
}

export interface MessagingLogger {
  info(data: unknown, message?: string): void;
  warn(data: unknown, message?: string): void;
  error(data: unknown, message?: string): void;
}

export type MessageHandler<T = unknown> = (
  envelope: MessageEnvelope<T>,
  raw: ConsumeInput,
) => Promise<void> | void;

/** Minimal structural type for a delivered AMQP message. */
export interface ConsumeInput {
  readonly content: Buffer;
  readonly fields: { readonly routingKey?: string };
  readonly properties: Record<string, unknown>;
  ack(allUpTo?: boolean): void;
  nack(allUpTo?: boolean, requeue?: boolean): void;
}

/** Minimal structural type for an AMQP channel. */
export interface AmqpChannelLike {
  assertExchange(name: string, type: string, options?: Record<string, unknown>): Promise<unknown>;
  assertQueue(name: string, options?: Record<string, unknown>): Promise<{ queue: string }>;
  bindQueue(queue: string, exchange: string, pattern: string): Promise<unknown>;
  publish(
    exchange: string,
    routingKey: string,
    content: Buffer,
    options?: Record<string, unknown>,
  ): boolean;
  consume(
    queue: string,
    onMessage: (message: ConsumeInput | null) => void,
    options?: Record<string, unknown>,
  ): Promise<{ consumerTag: string }>;
  close(): Promise<void>;
}

/** Minimal structural type for an AMQP connection. */
export interface AmqpConnectionLike {
  createChannel(): Promise<AmqpChannelLike>;
  close(): Promise<void>;
}

export type AmqpConnectFunction = (url: string) => Promise<AmqpConnectionLike>;

export interface PublishOptions {
  readonly type: string;
  readonly payload: unknown;
  readonly correlationId?: string;
  readonly routingKey?: string;
  readonly contentType?: string;
}

export interface SubscribeOptions {
  readonly queue: string;
  /** Topic pattern, for example "user.#". */
  readonly bindingKey: string;
  readonly exchange?: string;
  /** Prefetch count. Default: 10. */
  readonly prefetch?: number;
  /** Requeue failed messages. Default: false. */
  readonly requeueOnError?: boolean;
}

export interface RabbitMqClientOptions {
  readonly url: string;
  readonly exchange?: string;
  readonly logger?: MessagingLogger;
  /** Injectable for tests; defaults to amqplib.connect. */
  readonly connect?: AmqpConnectFunction;
  /** Connection attempts after the first failure. Default: 5. */
  readonly maxRetries?: number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
  readonly generateId?: () => string;
  readonly now?: () => Date;
}

export const DEFAULT_EXCHANGE = "microservice-create.events";
