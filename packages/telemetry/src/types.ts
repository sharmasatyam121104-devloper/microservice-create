import type { Attributes, Span, Tracer, TracerProvider } from "@opentelemetry/api";
import type { SpanExporter } from "@opentelemetry/sdk-trace";

export interface TelemetryOptions {
  /** Logical service name reported as service.name. */
  readonly serviceName: string;
  /** When false (default) no SDK is started and spans are never recorded. */
  readonly enabled?: boolean;
  /** OTLP HTTP trace collector URL. Default: http://localhost:4318/v1/traces. */
  readonly otlpEndpoint?: string;
  /** Deployment environment reported as deployment.environment.name. */
  readonly environment?: string;
  /** Extra resource attributes merged into the telemetry resource. */
  readonly resourceAttributes?: Record<string, string>;
  /** Test/advanced seam: custom exporter instead of the OTLP HTTP exporter. */
  readonly traceExporter?: SpanExporter;
  /** Test/advanced seam: use an existing provider instead of starting the SDK. */
  readonly tracerProvider?: TracerProvider;
}

export interface SpanRunOptions {
  readonly attributes?: Attributes;
}

export interface TelemetryHandle {
  /** True when this handle started (or was given) a recording tracer provider. */
  readonly enabled: boolean;
  readonly serviceName: string;
  getTracer(name?: string): Tracer;
  /**
   * Runs fn inside a span named `name`. Records exception + error status on
   * failure and always ends the span.
   */
  withSpan<T>(
    name: string,
    fn: (span: Span) => T | Promise<T>,
    options?: SpanRunOptions,
  ): Promise<T>;
  /** Flushes and stops the SDK. Safe to call more than once. */
  shutdown(): Promise<void>;
}
