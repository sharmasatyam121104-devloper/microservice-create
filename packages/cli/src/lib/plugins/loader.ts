import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { CliPlugin } from "./types.js";

export const pluginsFileName = "microservice.plugins.json";

export interface PluginFileEntry {
  readonly module: string;
  readonly enabled?: boolean;
}

export interface LoadPluginsResult {
  readonly plugins: readonly CliPlugin[];
  readonly errors: readonly string[];
}

interface PluginsFileShape {
  plugins?: unknown;
}

function isEntry(value: unknown): value is PluginFileEntry {
  if (typeof value === "string") {
    return value.trim().length > 0;
  }

  if (typeof value === "object" && value !== null) {
    const candidate = value as { module?: unknown; enabled?: unknown };
    return (
      typeof candidate.module === "string" &&
      candidate.module.trim().length > 0 &&
      (candidate.enabled === undefined || typeof candidate.enabled === "boolean")
    );
  }

  return false;
}

/** Walks up from startDirectory looking for microservice.plugins.json. */
export function findPluginsFile(startDirectory: string): string | undefined {
  let current = path.resolve(startDirectory);

  while (true) {
    const candidate = path.join(current, pluginsFileName);

    if (existsSync(candidate)) {
      return candidate;
    }

    const parent = path.dirname(current);

    if (parent === current) {
      return undefined;
    }

    current = parent;
  }
}

/** Parses the plugins file. Returns entries plus a parse error, if any. */
export function readPluginEntries(pluginsFilePath: string): {
  entries: PluginFileEntry[];
  error?: string;
} {
  let raw: string;

  try {
    raw = readFileSync(pluginsFilePath, "utf8");
  } catch (error) {
    return { entries: [], error: `cannot read ${pluginsFilePath}: ${String(error)}` };
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(raw) as PluginsFileShape;
  } catch (error) {
    return { entries: [], error: `invalid JSON in ${pluginsFilePath}: ${String(error)}` };
  }

  if (typeof parsed !== "object" || parsed === null) {
    return { entries: [], error: `${pluginsFileName} must contain a JSON object.` };
  }

  const list = (parsed as PluginsFileShape).plugins;

  if (list === undefined) {
    return { entries: [] };
  }

  if (!Array.isArray(list)) {
    return { entries: [], error: `${pluginsFileName}: "plugins" must be an array.` };
  }

  const entries: PluginFileEntry[] = [];
  const errors: string[] = [];

  list.forEach((item, index) => {
    if (typeof item === "string") {
      entries.push({ module: item });
      return;
    }

    if (isEntry(item)) {
      entries.push(item as PluginFileEntry);
      return;
    }

    errors.push(
      `${pluginsFileName}: entry at index ${index} must be a module string or { module, enabled } object.`,
    );
  });

  return {
    entries,
    ...(errors.length > 0 ? { error: errors.join("; ") } : {}),
  };
}

function extractPlugin(loaded: unknown, specifier: string): CliPlugin {
  const candidates: unknown[] = [];

  if (typeof loaded === "object" && loaded !== null) {
    const moduleRecord = loaded as { default?: unknown; plugin?: unknown };
    candidates.push(moduleRecord.plugin, moduleRecord.default);
  }

  for (const candidate of candidates) {
    if (
      typeof candidate === "object" &&
      candidate !== null &&
      typeof (candidate as { name?: unknown }).name === "string"
    ) {
      return candidate as CliPlugin;
    }
  }

  throw new Error(
    `${specifier} does not export a plugin (expected a default or "plugin" export with a name).`,
  );
}

function resolveModulePath(specifier: string, pluginsFilePath: string): string {
  if (specifier.startsWith(".") || path.isAbsolute(specifier)) {
    const baseDirectory = path.dirname(pluginsFilePath);
    return pathToFileURL(path.resolve(baseDirectory, specifier)).href;
  }

  try {
    const require = createRequire(pathToFileURL(pluginsFilePath).href);
    return pathToFileURL(require.resolve(specifier)).href;
  } catch {
    // Fall back to a bare specifier import (resolved from this package).
    return specifier;
  }
}

/**
 * Loads plugins declared in microservice.plugins.json above startDirectory.
 * Load failures are collected in `errors` instead of throwing, so a broken
 * plugin never takes the whole CLI down.
 */
export async function loadPlugins(startDirectory: string): Promise<LoadPluginsResult> {
  const pluginsFilePath = findPluginsFile(startDirectory);

  if (pluginsFilePath === undefined) {
    return { plugins: [], errors: [] };
  }

  const { entries, error } = readPluginEntries(pluginsFilePath);
  const errors: string[] = [];

  if (error !== undefined) {
    errors.push(error);
  }

  const plugins: CliPlugin[] = [];

  for (const entry of entries) {
    if (entry.enabled === false) {
      continue;
    }

    try {
      const specifier = resolveModulePath(entry.module, pluginsFilePath);
      const loaded = (await import(specifier)) as unknown;
      plugins.push(extractPlugin(loaded, entry.module));
    } catch (importError) {
      errors.push(`failed to load "${entry.module}": ${String(importError)}`);
    }
  }

  return { plugins, errors };
}
