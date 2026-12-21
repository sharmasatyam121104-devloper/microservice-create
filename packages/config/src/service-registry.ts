import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { findWorkspaceRoot } from "./workspace.js";

export const serviceRegistryFileName = "service-registry.json";

const serviceNameSchema = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
const serviceSlugSchema = z.string().regex(/^[a-z][a-z0-9-]*$/);
const routePrefixSchema = z.string().regex(/^\/api\/v1\/[a-z0-9-]+$/);
const envKeySchema = z.string().regex(/^[A-Z][A-Z0-9_]*$/);
const databaseBaseSchema = z.string().regex(/^[a-z][a-z0-9_]*$/);
const databaseNameSchema = z.string().regex(/^[a-z][a-z0-9_]*$/);

export const registeredServiceSchema = z
  .object({
    name: serviceNameSchema,
    type: z.enum(["gateway", "service"]),
    packageName: z.string().regex(/^@microservice-scapfold\/[a-z0-9-]+$/),
    directory: z.string().regex(/^apps\/(?:api-gateway|services\/[a-z0-9-]+)$/),
    port: z.number().int().min(1).max(65535),
    internalUrl: z.url(),
    public: z.boolean().optional(),
    routePrefix: routePrefixSchema.optional(),
    envKey: envKeySchema.optional(),
    slug: serviceSlugSchema.optional(),
    hasDatabase: z.boolean(),
    databaseName: databaseNameSchema.optional(),
    databaseProvider: z.enum(["mongodb", "prisma"]).optional(),
    hasRedis: z.boolean().optional(),
    exposeInDev: z.boolean().optional(),
    generated: z.boolean().optional(),
  })
  .superRefine((service, context) => {
    if (service.type === "gateway") {
      if (service.public !== true) {
        context.addIssue({
          code: "custom",
          path: ["public"],
          message: "The gateway must be public.",
        });
      }

      if (service.hasDatabase) {
        context.addIssue({
          code: "custom",
          path: ["hasDatabase"],
          message: "The gateway cannot own a database.",
        });
      }

      return;
    }

    if (!service.routePrefix) {
      context.addIssue({
        code: "custom",
        path: ["routePrefix"],
        message: "A service must declare its route prefix.",
      });
    }

    if (!service.envKey) {
      context.addIssue({
        code: "custom",
        path: ["envKey"],
        message: "A service must declare its gateway environment key.",
      });
    }

    if (!service.slug) {
      context.addIssue({
        code: "custom",
        path: ["slug"],
        message: "A service must declare its slug.",
      });
    }

    if (service.hasDatabase && !service.databaseName) {
      context.addIssue({
        code: "custom",
        path: ["databaseName"],
        message: "A database-backed service must declare its database name.",
      });
    }

    if (!service.hasDatabase && service.databaseName) {
      context.addIssue({
        code: "custom",
        path: ["databaseName"],
        message: "A stateless service cannot declare a database name.",
      });
    }
  });

export const serviceRegistrySchema = z
  .object({
    version: z.literal(1),
    portRange: z
      .object({
        start: z.number().int().min(1).max(65535),
        assignmentStart: z.number().int().min(1).max(65535),
        end: z.number().int().min(1).max(65535),
      })
      .superRefine((range, context) => {
        if (range.start > range.assignmentStart || range.assignmentStart > range.end) {
          context.addIssue({
            code: "custom",
            message: "Port range must satisfy start <= assignmentStart <= end.",
          });
        }
      }),
      databaseBase: databaseBaseSchema.optional(),
      services: z.array(registeredServiceSchema).min(1),
  })
  .superRefine((registry, context) => {
    const gateways = registry.services.filter((service) => service.type === "gateway");

    if (gateways.length !== 1) {
      context.addIssue({
        code: "custom",
        path: ["services"],
        message: "The registry must contain exactly one gateway.",
      });
    }

    const uniqueValues: Array<{
      key: keyof RegisteredService;
      label: string;
      normalize?: (value: string) => string;
    }> = [
      { key: "name", label: "name" },
      { key: "packageName", label: "package name" },
      { key: "directory", label: "directory" },
      { key: "routePrefix", label: "route prefix", normalize: (value) => value.toLowerCase() },
      { key: "envKey", label: "environment key" },
    ];

    for (const { key, label, normalize = (value: string) => value } of uniqueValues) {
      const seen = new Map<string, number>();

      registry.services.forEach((service, index) => {
        const value = service[key];

        if (typeof value !== "string") {
          return;
        }

        const normalizedValue = normalize(value);
        const firstIndex = seen.get(normalizedValue);

        if (firstIndex !== undefined) {
          context.addIssue({
            code: "custom",
            path: ["services", index, key],
            message: `Duplicate ${label} "${value}" (already used by services[${firstIndex}]).`,
          });
        } else {
          seen.set(normalizedValue, index);
        }
      });
    }

    const seenPorts = new Map<number, number>();

    registry.services.forEach((service, index) => {
      if (service.port < registry.portRange.start || service.port > registry.portRange.end) {
        context.addIssue({
          code: "custom",
          path: ["services", index, "port"],
          message:
            `Port ${service.port} is outside the configured range ` +
            `${registry.portRange.start}-${registry.portRange.end}.`,
        });
      }

      const firstIndex = seenPorts.get(service.port);

      if (firstIndex !== undefined) {
        context.addIssue({
          code: "custom",
          path: ["services", index, "port"],
          message: `Duplicate port ${service.port} (already used by services[${firstIndex}]).`,
        });
      } else {
        seenPorts.set(service.port, index);
      }
    });
  });

export type RegisteredService = z.infer<typeof registeredServiceSchema>;
export type ServiceRegistry = z.infer<typeof serviceRegistrySchema>;
export type RoutedService = RegisteredService & {
  type: "service";
  routePrefix: string;
  envKey: string;
  slug: string;
};

export class ServiceRegistryError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "ServiceRegistryError";
  }
}

export function resolveServiceRegistryPath(startDirectory: string = process.cwd()): string {
  return path.join(findWorkspaceRoot(startDirectory), serviceRegistryFileName);
}

export function loadServiceRegistry(startDirectory: string = process.cwd()): ServiceRegistry {
  const registryPath = resolveServiceRegistryPath(startDirectory);

  if (!existsSync(registryPath)) {
    throw new ServiceRegistryError(`Service registry was not found at "${registryPath}".`);
  }

  let registrySource: unknown;

  try {
    registrySource = JSON.parse(readFileSync(registryPath, "utf8")) as unknown;
  } catch (error) {
    throw new ServiceRegistryError(
      `Could not parse service registry at "${registryPath}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const result = serviceRegistrySchema.safeParse(registrySource);

  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const location = issue.path.length > 0 ? issue.path.join(".") : "registry";
      return `${location}: ${issue.message}`;
    });

    throw new ServiceRegistryError(
      `Invalid service registry at "${registryPath}". ${problems.join("; ")}`,
    );
  }

  return result.data;
}

export function getRoutedServices(registry: ServiceRegistry): RoutedService[] {
  return registry.services.filter(
    (service): service is RoutedService =>
      service.type === "service" &&
      typeof service.routePrefix === "string" &&
      typeof service.envKey === "string" &&
      typeof service.slug === "string",
  );
}
