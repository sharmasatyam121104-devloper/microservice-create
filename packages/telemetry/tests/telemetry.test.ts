import { SpanStatusCode, trace } from "@opentelemetry/api";
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
} from "@opentelemetry/sdk-trace";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_OTLP_ENDPOINT, initTelemetry } from "../src/index.js";

afterEach(async () => {
  // Reset the global tracer provider so tests stay isolated.
  trace.disable();
});

describe("initTelemetry disabled by default", () => {
  it("rejects an empty service name", () => {
    expect(() => initTelemetry({ serviceName: "  " })).toThrow(
      "serviceName must be a non-empty string.",
    );
    expect(() => initTelemetry({ serviceName: "" })).toThrow(
      "serviceName must be a non-empty string.",
    );
  });

  it("returns a disabled handle without starting an SDK", () => {
    const telemetry = initTelemetry({ serviceName: "my-service" });

    expect(telemetry.enabled).toBe(false);
    expect(telemetry.serviceName).toBe("my-service");
    expect(telemetry.getTracer().startSpan("probe").isRecording()).toBe(false);
  });

  it("runs withSpan without recording and returns the value", async () => {
    const telemetry = initTelemetry({ serviceName: "my-service" });

    const result = await telemetry.withSpan("work", (span) => {
      expect(span.isRecording()).toBe(false);
      return 42;
    });

    expect(result).toBe(42);
  });

  it("propagates errors from withSpan", async () => {
    const telemetry = initTelemetry({ serviceName: "my-service" });

    await expect(
      telemetry.withSpan("failing", () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });

  it("shutdown resolves without doing anything", async () => {
    const telemetry = initTelemetry({ serviceName: "my-service" });

    await expect(telemetry.shutdown()).resolves.toBeUndefined();
    await expect(telemetry.shutdown()).resolves.toBeUndefined();
  });
});

describe("initTelemetry enabled", () => {
  it("exports successful spans with resource attributes", async () => {
    trace.disable();
    const exporter = new InMemorySpanExporter();

    const telemetry = initTelemetry({
      serviceName: "checkout-service",
      enabled: true,
      environment: "staging",
      resourceAttributes: { "service.version": "1.2.3" },
      traceExporter: exporter,
    });

    expect(telemetry.enabled).toBe(true);

    const value = await telemetry.withSpan(
      "charge",
      (span) => {
        expect(span.isRecording()).toBe(true);
        return "paid";
      },
      { attributes: { "payment.provider": "stripe" } },
    );
    expect(value).toBe("paid");

    // Assert before shutdown: InMemorySpanExporter.shutdown() resets spans.
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);

    const [span] = spans;
    expect(span?.name).toBe("charge");
    expect(span?.status.code).toBe(SpanStatusCode.OK);
    expect(span?.attributes["payment.provider"]).toBe("stripe");
    expect(span?.resource.attributes["service.name"]).toBe("checkout-service");
    expect(span?.resource.attributes["deployment.environment.name"]).toBe("staging");
    expect(span?.resource.attributes["service.version"]).toBe("1.2.3");

    await telemetry.shutdown();
  });

  it("records error status and exception events on failure", async () => {
    trace.disable();
    const exporter = new InMemorySpanExporter();

    const telemetry = initTelemetry({
      serviceName: "checkout-service",
      enabled: true,
      traceExporter: exporter,
    });

    await expect(
      telemetry.withSpan("charge", () => {
        throw new Error("card declined");
      }),
    ).rejects.toThrow("card declined");

    const [span] = exporter.getFinishedSpans();
    expect(span?.name).toBe("charge");
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.status.message).toBe("card declined");
    expect(span?.events.map((event) => event.name)).toContain("exception");

    await telemetry.shutdown();
  });

  it("shutdown is idempotent", async () => {
    trace.disable();
    const exporter = new InMemorySpanExporter();

    const telemetry = initTelemetry({
      serviceName: "svc",
      enabled: true,
      traceExporter: exporter,
    });

    await telemetry.shutdown();
    await telemetry.shutdown();

    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it("starts with the default OTLP exporter when none is injected", async () => {
    trace.disable();

    const telemetry = initTelemetry({
      serviceName: "otlp-service",
      enabled: true,
      environment: "test",
    });

    expect(telemetry.enabled).toBe(true);
    // No spans were created, so shutdown does not attempt a network export.
    await expect(telemetry.shutdown()).resolves.toBeUndefined();
  });

  it("uses an injected tracer provider without starting the SDK", async () => {
    const exporter = new InMemorySpanExporter();
    const provider = new TracerProvider({
      spanProcessors: [new SimpleSpanProcessor({ exporter })],
    });

    const telemetry = initTelemetry({
      serviceName: "injected",
      enabled: true,
      tracerProvider: provider,
    });

    await telemetry.withSpan("inline", () => undefined);

    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0]?.name).toBe("inline");

    // The injected provider belongs to the caller; shutdown must not touch it.
    await telemetry.shutdown();
    expect(exporter.getFinishedSpans()).toHaveLength(1);

    await provider.shutdown();
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it("exports the default OTLP endpoint", () => {
    expect(DEFAULT_OTLP_ENDPOINT).toBe("http://localhost:4318/v1/traces");
  });
});
