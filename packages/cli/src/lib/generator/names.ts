import type { RegisteredService } from "@microservice-scapfold/config";

export interface ServiceNameDetails {
  readonly name: string;
  readonly baseName: string;
  readonly slug: string;
  readonly packageName: string;
  readonly directory: string;
  readonly routePrefix: string;
  readonly envKey: string;
  readonly databaseName: string;
}

export function toPascalCase(value: string): string {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

export function toLowerCamelCase(value: string): string {
  const pascalValue = toPascalCase(value);
  return pascalValue.charAt(0).toLowerCase() + pascalValue.slice(1);
}

export function toUpperSnakeCase(value: string): string {
  return value.replaceAll("-", "_").toUpperCase();
}

export function toEntityName(value: string): string {
  const normalized = value.trim().toLowerCase();

  if (normalized.endsWith("ies") && normalized.length > 3) {
    return `${normalized.slice(0, -3)}y`;
  }

  if (/(ss|sh|ch|x)es$/.test(normalized)) {
    return normalized.slice(0, -2);
  }

  if (normalized.endsWith("s") && !/(ss|us|is)$/.test(normalized) && normalized.length > 1) {
    return normalized.slice(0, -1);
  }

  return normalized;
}

export function toDatabaseIdentifier(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!normalized) return "app";
  return /^[0-9]/.test(normalized) ? `db_${normalized}` : normalized;
}

export function serviceDatabaseName(databaseBase: string, serviceBase: string): string {
  return `${toDatabaseIdentifier(databaseBase)}_${toDatabaseIdentifier(serviceBase)}`;
}

export function isAuthServiceName(input: string): boolean {
  const normalizedInput = input.trim().toLowerCase();
  return normalizedInput === "auth" || normalizedInput === "auth-service";
}

export function serviceShortName(service: RegisteredService): string {
  return service.type === "gateway"
    ? "gateway"
    : service.name.endsWith("-service")
      ? service.name.slice(0, -"-service".length)
      : service.name;
}

export function normalizeServiceName(input: string, databaseName?: string): ServiceNameDetails {
  const normalizedInput = input.trim().toLowerCase();

  if (!/^[a-z][a-z0-9-]*$/.test(normalizedInput)) {
    throw new Error(
      "Service names must start with a letter and contain only lowercase letters, numbers, and hyphens.",
    );
  }

  const baseName = normalizedInput.endsWith("-service")
    ? normalizedInput.slice(0, -"-service".length)
    : normalizedInput;

  if (!baseName || baseName.endsWith("-")) {
    throw new Error("Service name must include a name before the -service suffix.");
  }

  const name = `${baseName}-service`;

  return {
    name,
    baseName,
    slug: baseName,
    packageName: `@microservice-scapfold/${name}`,
    directory: `apps/services/${name}`,
    routePrefix: `/api/v1/${baseName}`,
    envKey: `${toUpperSnakeCase(name)}_URL`,
    databaseName: databaseName ?? `microservice_scapfold_${toDatabaseIdentifier(baseName)}`,
  };
}
