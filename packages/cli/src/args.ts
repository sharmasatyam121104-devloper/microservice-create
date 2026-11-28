export type OptionValue = string | number | boolean;

export interface OptionSpec {
  readonly name: string;
  readonly type: "string" | "number" | "boolean";
  readonly short?: string;
  readonly description: string;
  readonly valueLabel?: string;
  readonly defaultValue?: OptionValue;
}

export interface PositionalSpec {
  readonly name: string;
  readonly description: string;
  readonly required: boolean;
  readonly variadic?: boolean;
}

export interface ParsedArguments {
  readonly options: Record<string, OptionValue>;
  readonly positionals: string[];
}

export class ArgumentError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ArgumentError";
  }
}

function findSpec(specs: readonly OptionSpec[], token: string): OptionSpec | undefined {
  return specs.find(
    (spec) =>
      token === `--${spec.name}` || (spec.short !== undefined && token === `-${spec.short}`),
  );
}

function coerceValue(spec: OptionSpec, raw: string, flag: string): OptionValue {
  if (spec.type === "string") {
    return raw;
  }

  const value = Number(raw);

  if (!Number.isFinite(value)) {
    throw new ArgumentError(`Option "${flag}" expects a number, got "${raw}".`);
  }

  return value;
}

function takeValue(
  argv: readonly string[],
  index: { current: number },
  flag: string,
  inlineValue: string | undefined,
): string {
  if (inlineValue !== undefined) {
    if (inlineValue.length === 0) {
      throw new ArgumentError(`Option "${flag}" requires a value.`);
    }

    return inlineValue;
  }

  const next = argv[index.current];
  index.current += 1;

  if (next === undefined || next.startsWith("-")) {
    throw new ArgumentError(`Option "${flag}" requires a value.`);
  }

  return next;
}

export function parseArguments(
  argv: readonly string[],
  specs: readonly OptionSpec[],
): ParsedArguments {
  const options: Record<string, OptionValue> = {};

  for (const spec of specs) {
    if (spec.defaultValue !== undefined) {
      options[spec.name] = spec.defaultValue;
    }
  }

  const positionals: string[] = [];
  const index = { current: 0 };
  let positionalsOnly = false;

  while (index.current < argv.length) {
    const token = argv[index.current];
    index.current += 1;

    if (positionalsOnly) {
      positionals.push(token);
      continue;
    }

    if (token === "--") {
      positionalsOnly = true;
      continue;
    }

    if (token.startsWith("--")) {
      const equalsIndex = token.indexOf("=");
      const flag = equalsIndex === -1 ? token : token.slice(0, equalsIndex);
      const inlineValue = equalsIndex === -1 ? undefined : token.slice(equalsIndex + 1);

      let spec = findSpec(specs, flag);
      let negated = false;

      if (spec === undefined && flag.startsWith("--no-")) {
        const positiveFlag = `--${flag.slice("--no-".length)}`;
        const candidate = findSpec(specs, positiveFlag);

        if (candidate !== undefined && candidate.type === "boolean") {
          spec = candidate;
          negated = true;
        }
      }

      if (spec === undefined) {
        throw new ArgumentError(`Unknown option "${flag}".`);
      }

      if (spec.type === "boolean") {
        if (inlineValue !== undefined) {
          throw new ArgumentError(`Option "${flag}" does not take a value.`);
        }

        options[spec.name] = !negated;
        continue;
      }

      options[spec.name] = coerceValue(spec, takeValue(argv, index, flag, inlineValue), flag);
      continue;
    }

    if (token.startsWith("-") && token.length > 1) {
      const equalsIndex = token.indexOf("=");
      const head = equalsIndex === -1 ? token : token.slice(0, equalsIndex);
      const inlineValue = equalsIndex === -1 ? undefined : token.slice(equalsIndex + 1);

      let spec = findSpec(specs, head);
      let attachedValue: string | undefined;

      if (spec === undefined && head.length > 2) {
        const candidate = findSpec(specs, head.slice(0, 2));

        if (candidate !== undefined && candidate.type !== "boolean") {
          spec = candidate;
          attachedValue = head.slice(2);
        }
      }

      if (spec === undefined) {
        throw new ArgumentError(`Unknown option "${head}".`);
      }

      if (spec.type === "boolean") {
        if (inlineValue !== undefined) {
          throw new ArgumentError(`Option "${head}" does not take a value.`);
        }

        options[spec.name] = true;
        continue;
      }

      if (inlineValue !== undefined && inlineValue.length === 0) {
        throw new ArgumentError(`Option "${head}" requires a value.`);
      }

      let raw: string;

      if (inlineValue !== undefined) {
        raw = inlineValue;
      } else if (attachedValue !== undefined) {
        raw = attachedValue;
      } else {
        raw = takeValue(argv, index, head, undefined);
      }

      options[spec.name] = coerceValue(spec, raw, head);
      continue;
    }

    positionals.push(token);
  }

  return { options, positionals };
}
