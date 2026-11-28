export interface Colorizer {
  readonly enabled: boolean;
  green(text: string): string;
  yellow(text: string): string;
  cyan(text: string): string;
  strip(text: string): string;
}

const codes = {
  green: "32",
  yellow: "33",
  cyan: "36",
} as const;

const reset = "\u001b[0m";

export function shouldUseColor(env: NodeJS.ProcessEnv, isTTY: boolean): boolean {
  if (env.NO_COLOR !== undefined && env.NO_COLOR !== "0" && env.NO_COLOR !== "false") {
    return false;
  }

  if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== "0" && env.FORCE_COLOR !== "false") {
    return true;
  }

  return isTTY;
}

export function createColorizer(enabled: boolean): Colorizer {
  const paint = (code: string, text: string): string =>
    enabled ? `\u001b[${code}m${text}${reset}` : text;
  const escapeCodes = [
    `\u001b[${codes.green}m`,
    `\u001b[${codes.yellow}m`,
    `\u001b[${codes.cyan}m`,
    reset,
  ];

  return {
    enabled,
    green: (text) => paint(codes.green, text),
    yellow: (text) => paint(codes.yellow, text),
    cyan: (text) => paint(codes.cyan, text),
    strip: (text) => escapeCodes.reduce((value, code) => value.split(code).join(""), text),
  };
}
