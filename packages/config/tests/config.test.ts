import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseByteSize } from "../src/byte-size.js";
import { parseEnvironment } from "../src/env.js";

describe("parseEnvironment", () => {
  it("applies defaults for optional values", () => {
    const schema = z.object({
      PORT: z.coerce.number().int().positive().default(4000),
    });

    const result = parseEnvironment(schema, {});

    expect(result.PORT).toBe(4000);
  });

  it("rejects invalid values with a readable error", () => {
    const schema = z.object({
      PORT: z.coerce.number().int().positive(),
    });

    expect(() => parseEnvironment(schema, { PORT: "not-a-port" })).toThrow(
      "Invalid environment configuration",
    );
  });
});

describe("parseByteSize", () => {
  it("converts common units to bytes", () => {
    expect(parseByteSize("512kb")).toBe(512 * 1024);
    expect(parseByteSize("1mb")).toBe(1024 * 1024);
    expect(parseByteSize("2 gb")).toBe(2 * 1024 * 1024 * 1024);
  });

  it("rejects unsupported values", () => {
    expect(() => parseByteSize("large")).toThrow('Invalid byte size "large"');
  });
});
