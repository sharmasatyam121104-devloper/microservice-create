import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseVariant } from "./auth-database.js";

export type TemplateRootName = "service" | "service-auth" | "module" | "artifact";

export interface TemplateFile {
  readonly root: TemplateRootName;
  readonly template: string;
  readonly output: string;
  readonly databaseOnly?: boolean;
  readonly databaseVariants?: readonly DatabaseVariant[];
  readonly moduleContext?: string;
}

const sharedServiceTemplateFiles: readonly TemplateFile[] = [
  { root: "service", template: "tsconfig.json.template", output: "tsconfig.json" },
  { root: "service", template: ".env.template", output: ".env" },
  { root: "service", template: "Dockerfile.template", output: "Dockerfile" },
  { root: "service", template: ".dockerignore.template", output: ".dockerignore" },
  { root: "service", template: "vitest.config.ts.template", output: "vitest.config.ts" },
  { root: "service", template: "src/server.ts.template", output: "src/server.ts" },
  { root: "service", template: "src/config/env.ts.template", output: "src/config/env.ts" },
  {
    root: "service",
    template: "src/config/database.ts.template",
    output: "src/config/database.ts",
  },
  { root: "service", template: "src/lib/redis.ts.template", output: "src/lib/redis.ts" },
  { root: "service", template: "src/lib/cache.ts.template", output: "src/lib/cache.ts" },
  {
    root: "service",
    template: "src/middleware/request-id.middleware.ts.template",
    output: "src/middleware/request-id.middleware.ts",
  },
  {
    root: "service",
    template: "src/middleware/not-found.middleware.ts.template",
    output: "src/middleware/not-found.middleware.ts",
  },
  {
    root: "service",
    template: "src/middleware/error.middleware.ts.template",
    output: "src/middleware/error.middleware.ts",
  },
  {
    root: "service",
    template: "src/lib/database.prisma.ts.template",
    output: "src/lib/database.ts",
    databaseVariants: ["prisma"],
  },
  { root: "service", template: "tests/health.test.ts.template", output: "tests/health.test.ts" },
];

const moduleTemplateFiles: readonly TemplateFile[] = [
  {
    root: "module",
    template: "types.ts.template",
    output: "src/modules/example/example.types.ts",
    moduleContext: "example",
  },
  {
    root: "module",
    template: "schema.ts.template",
    output: "src/modules/example/example.schema.ts",
    moduleContext: "example",
  },
  {
    root: "module",
    template: "service.ts.template",
    output: "src/modules/example/example.service.ts",
    moduleContext: "example",
  },
  {
    root: "module",
    template: "repository.ts.template",
    output: "src/modules/example/example.repository.ts",
    moduleContext: "example",
  },
  {
    root: "module",
    template: "routes.ts.template",
    output: "src/modules/example/example.routes.ts",
    moduleContext: "example",
  },
  {
    root: "module",
    template: "controller.ts.template",
    output: "src/modules/example/example.controller.ts",
    moduleContext: "example",
  },
  {
    root: "module",
    template: "model.ts.template",
    output: "src/modules/example/example.model.ts",
    databaseOnly: true,
    moduleContext: "example",
  },
];

function rebaseServiceRoot(
  files: readonly TemplateFile[],
  root: "service" | "service-auth",
): readonly TemplateFile[] {
  return files.map((file) => (file.root === "service" ? { ...file, root } : file));
}

export const serviceTemplateFiles: readonly TemplateFile[] = [
  { root: "service", template: "package.json.template", output: "package.json" },
  { root: "service", template: ".env.example.template", output: ".env.example" },
  { root: "service", template: "README.md.template", output: "README.md" },
  { root: "service", template: "src/app.ts.template", output: "src/app.ts" },
  ...sharedServiceTemplateFiles,
  {
    root: "service",
    template: "src/lib/database.mongodb.ts.template",
    output: "src/lib/database.ts",
    databaseVariants: ["mongodb"],
  },
  {
    root: "service",
    template: "src/routes/service.routes.ts.template",
    output: "src/routes/{{entityName}}.routes.ts",
  },
  {
    root: "service",
    template: "src/controllers/service.controller.ts.template",
    output: "src/controllers/{{entityName}}.controller.ts",
  },
  {
    root: "service",
    template: "src/services/service.service.ts.template",
    output: "src/services/{{entityName}}.service.ts",
  },
  {
    root: "service",
    template: "src/models/service.model.ts.template",
    output: "src/models/{{entityName}}.model.ts",
    databaseVariants: ["mongodb"],
  },
  { root: "service", template: "src/routes/index.ts.template", output: "src/routes/index.ts" },
  {
    root: "service",
    template: "src/types/express.d.ts.template",
    output: "src/types/express.d.ts",
  },
  {
    root: "service",
    template: "prisma/schema.prisma.template",
    output: "prisma/schema.prisma",
    databaseVariants: ["prisma"],
  },
  {
    root: "service",
    template: "prisma/migrations/.gitkeep.template",
    output: "prisma/migrations/.gitkeep",
    databaseVariants: ["prisma"],
  },
  {
    root: "service",
    template: "prisma/migrations/0001_init/migration.sql.template",
    output: "prisma/migrations/0001_init/migration.sql",
    databaseVariants: ["prisma"],
  },
];

export const authServiceTemplateFiles: readonly TemplateFile[] = [
  { root: "service-auth", template: "package.json.template", output: "package.json" },
  { root: "service-auth", template: ".env.example.template", output: ".env.example" },
  { root: "service-auth", template: "README.md.template", output: "README.md" },
  { root: "service-auth", template: "src/app.ts.template", output: "src/app.ts" },
  ...rebaseServiceRoot(sharedServiceTemplateFiles, "service-auth"),
  {
    root: "service-auth",
    template: "src/lib/database.mongodb.ts.template",
    output: "src/lib/database.ts",
    databaseVariants: ["mongodb"],
  },
  { root: "service-auth", template: "src/routes/index.ts.template", output: "src/routes/index.ts" },
  {
    root: "service-auth",
    template: "src/routes/auth.routes.ts.template",
    output: "src/routes/auth.routes.ts",
  },
  {
    root: "service-auth",
    template: "src/controllers/auth.controller.mongodb.ts.template",
    output: "src/controllers/auth.controller.ts",
    databaseVariants: ["mongodb"],
  },
  {
    root: "service-auth",
    template: "src/controllers/auth.controller.prisma.ts.template",
    output: "src/controllers/auth.controller.ts",
    databaseVariants: ["prisma"],
  },
  {
    root: "service-auth",
    template: "src/middleware/auth.middleware.ts.template",
    output: "src/middleware/auth.middleware.ts",
  },
  {
    root: "service-auth",
    template: "src/lib/jwt.ts.template",
    output: "src/lib/jwt.ts",
  },
  {
    root: "service-auth",
    template: "src/models/user.model.ts.template",
    output: "src/models/user.model.ts",
    databaseVariants: ["mongodb"],
  },
  {
    root: "service-auth",
    template: "prisma/schema.prisma.template",
    output: "prisma/schema.prisma",
    databaseVariants: ["prisma"],
  },
  {
    root: "service-auth",
    template: "prisma/migrations/.gitkeep.template",
    output: "prisma/migrations/.gitkeep",
    databaseVariants: ["prisma"],
  },
  {
    root: "service-auth",
    template: "prisma/migrations/0001_init/migration.sql.template",
    output: "prisma/migrations/0001_init/migration.sql",
    databaseVariants: ["prisma"],
  },
  {
    root: "service-auth",
    template: "src/types/user.types.ts.template",
    output: "src/types/user.types.ts",
  },
  {
    root: "service-auth",
    template: "src/types/express.d.ts.template",
    output: "src/types/express.d.ts",
  },
];

export function serviceTemplateFilesFor(auth: boolean): readonly TemplateFile[] {
  return auth ? authServiceTemplateFiles : serviceTemplateFiles;
}

export function resolveTemplatesRoot(): string {
  const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDirectory, "..", "..", "..", "templates");
}

export function resolveTemplateRoot(root: TemplateRootName): string {
  return path.join(resolveTemplatesRoot(), root);
}
