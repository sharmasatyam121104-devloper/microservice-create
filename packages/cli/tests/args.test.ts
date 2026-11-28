import { describe, expect, it } from "vitest";
import { ArgumentError, parseArguments, type OptionSpec } from "../src/args.js";

const specs: readonly OptionSpec[] = [
  { name: "port", type: "number", description: "Port number" },
  { name: "json", type: "boolean", description: "JSON output" },
  { name: "database", type: "boolean", description: "Database toggle" },
  { name: "expose", type: "boolean", description: "Expose toggle", defaultValue: true },
  { name: "name", type: "string", short: "n", description: "Name" },
  { name: "level", type: "string", description: "Level", defaultValue: "info" },
];

describe("parseArguments", () => {
  it("collects positionals and applies option defaults", () => {
    const result = parseArguments(["billing"], specs);

    expect(result.positionals).toEqual(["billing"]);
    expect(result.options.level).toBe("info");
    expect(result.options.port).toBeUndefined();
    expect(result.options.json).toBeUndefined();
  });

  it("parses long options with a separate value and with equals syntax", () => {
    expect(parseArguments(["--port", "4005"], specs).options.port).toBe(4005);
    expect(parseArguments(["--port=4006"], specs).options.port).toBe(4006);
    expect(parseArguments(["--name", "billing"], specs).options.name).toBe("billing");
    expect(parseArguments(["--name=billing"], specs).options.name).toBe("billing");
  });

  it("parses short options, attached values, and equals syntax", () => {
    expect(parseArguments(["-n", "billing"], specs).options.name).toBe("billing");
    expect(parseArguments(["-n=billing"], specs).options.name).toBe("billing");
    expect(parseArguments(["-n4005"], specs).options.name).toBe("4005");
  });

  it("treats boolean options as true and supports --no- negation", () => {
    expect(parseArguments(["--json"], specs).options.json).toBe(true);
    expect(parseArguments([], specs).options.json).toBeUndefined();
    expect(parseArguments([], specs).options.expose).toBe(true);
    expect(parseArguments(["--no-expose"], specs).options.expose).toBe(false);
    expect(parseArguments(["--no-database"], specs).options.database).toBe(false);
  });

  it("stops option parsing after --", () => {
    const result = parseArguments(["--", "--json", "-n"], specs);

    expect(result.positionals).toEqual(["--json", "-n"]);
    expect(result.options.json).toBeUndefined();
  });

  it("rejects unknown options", () => {
    expect(() => parseArguments(["--nope"], specs)).toThrow(ArgumentError);
    expect(() => parseArguments(["--nope"], specs)).toThrow('Unknown option "--nope"');
    expect(() => parseArguments(["-z"], specs)).toThrow('Unknown option "-z"');
  });

  it("rejects missing and empty values", () => {
    expect(() => parseArguments(["--port"], specs)).toThrow('Option "--port" requires a value');
    expect(() => parseArguments(["--port="], specs)).toThrow('Option "--port" requires a value');
    expect(() => parseArguments(["--port", "--json"], specs)).toThrow(
      'Option "--port" requires a value',
    );
  });

  it("rejects non-numeric values for number options", () => {
    expect(() => parseArguments(["--port", "abc"], specs)).toThrow(
      'Option "--port" expects a number, got "abc".',
    );
  });

  it("rejects values for boolean options", () => {
    expect(() => parseArguments(["--json=true"], specs)).toThrow(
      'Option "--json" does not take a value.',
    );
  });
});
