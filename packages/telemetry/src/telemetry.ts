import {
  SpanStatusCode,
  trace,
  type Span,
  type Tracer,
  type TracerProvider,
} from "@opentelemetry/api";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { defaultResource, resourceFromAttributes } from "@opentelemetry/resources";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { SimpleSpanProcessor } from "@opentelemetry/sdk-trace";
import {
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
  ATTR_SERVICE_NAME,
} from "@opentelemetry/semantic-conventions";
import type { SpanRunOptions, TelemetryHandle, TelemetryOptions } from "./types.js";

export const DEFAULT_OTLP_ENDPOINT = "http://localhost:4318/v1/traces";

class Handle implements TelemetryHandle {
  private shutdownPromise: Promise<void> | undefined;

  public constructor(
    public readonly enabled: boolean,
    public readonly serviceName: string,
    private readonly provider: TracerProvider | undefined,
    private readonly sdk: NodeSDK | undefined,
  ) {}

  public getTracer(name: string = this.serviceName): Tracer {
    if (this.provider !== undefined) {
      return this.provider.getTracer(name);
    }

    return trace.getTracer(name);
  }

  public async withSpan<T>(
    name: string,
    fn: (span: Span) => T | Promise<T>,
    options?: SpanRunOptions,
  ): Promise<T> {
    const span = this.getTracer().startSpan(
      name,
      options?.attributes !== undefined ? { attributes: options.attributes } : undefined,
    );

    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error instanceof Error ? error.message : String(error),
      });

      if (error instanceof Error) {
        span.recordException(error);
      }

      throw error;
    } finally {
      span.end();
    }
  }

  public shutdown(): Promise<void> {
    if (this.shutdownPromise === undefined) {
      this.shutdownPromise = this.sdk !== undefined ? this.sdk.shutdown() : Promise.resolve();
    }

    return this.shutdownPromise;
  }
}

/**
 * Initializes telemetry for a service.
 *
 * Disabled by default: without `enabled: true` no OpenTelemetry SDK is
 * started, so applications opt in explicitly. When enabled, spans are
 * exported over OTLP HTTP unless a custom exporter/provider is injected.
 */
export function initTelemetry(options: TelemetryOptions): TelemetryHandle {
  if (typeof options.serviceName !== "string" || options.serviceName.trim().length === 0) {
    throw new Error("serviceName must be a non-empty string.");
  }

  const enabled = options.enabled === true;

  if (!enabled) {
    return new Handle(false, options.serviceName, undefined, undefined);
  }

  if (options.tracerProvider !== undefined) {
    return new Handle(true, options.serviceName, options.tracerProvider, undefined);
  }

  const resourceAttributes: Record<string, string> = {
    [ATTR_SERVICE_NAME]: options.serviceName,
    ...(options.environment !== undefined
      ? { [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: options.environment }
      : {}),
    ...options.resourceAttributes,
  };

  const exporter =
    options.traceExporter ??
    new OTLPTraceExporter({ url: options.otlpEndpoint ?? DEFAULT_OTLP_ENDPOINT });

  const sdk = new NodeSDK({
    serviceName: options.serviceName,
    // An injected exporter (tests, debugging) exports synchronously via a
    // SimpleSpanProcessor; the default OTLP path uses the SDK's batch
    // processor for production throughput.
    ...(options.traceExporter !== undefined
      ? { spanProcessors: [new SimpleSpanProcessor({ exporter })] }
      : { traceExporter: exporter }),
    resource: defaultResource().merge(resourceFromAttributes(resourceAttributes)),
    autoDetectResources: false,
  });

  sdk.start();

  return new Handle(true, options.serviceName, undefined, sdk);
}
