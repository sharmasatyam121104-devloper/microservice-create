import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AuthDatabaseVariant } from "./auth-database.js";

export type TemplateRootName = "service" | "module" | "artifact";

export interface TemplateFile {
  readonly root: TemplateRootName;
  readonly template: string;
  readonly output: string;
  readonly databaseOnly?: boolean;
  readonly authVariants?: readonly AuthDatabaseVariant[];
  readonly moduleContext?: string;
}

export const serviceTemplateFiles: readonly TemplateFile[] = [
  { root: "service", template: "package.json.template", output: "package.json" },
  { root: "service", template: "tsconfig.json.template", output: "tsconfig.json" },
  { root: "service", template: ".env.example.template", output: ".env.example" },
  {
    root: "service",
    template: ".env.template",
    output: ".env",
    authVariants: ["mongodb", "prisma"],
  },
  { root: "service", template: "Dockerfile.template", output: "Dockerfile" },
  { root: "service", template: "README.md.template", output: "README.md" },
  { root: "service", template: ".dockerignore.template", output: ".dockerignore" },
  { root: "service", template: "vitest.config.ts.template", output: "vitest.config.ts" },
  { root: "service", template: "src/app.ts.template", output: "src/app.ts" },
  { root: "service", template: "src/server.ts.template", output: "src/server.ts" },
  { root: "service", template: "src/config/env.ts.template", output: "src/config/env.ts" },
  {
    root: "service",
    template: "src/config/database.ts.template",
    output: "src/config/database.ts",
    databaseOnly: true,
    authVariants: ["none"],
  },
  {
    root: "service",
    template: "src/config/database.auth.ts.template",
    output: "src/config/database.ts",
    databaseOnly: true,
    authVariants: ["mongodb", "prisma"],
  },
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
  { root: "service", template: "src/routes/index.ts.template", output: "src/routes/index.ts" },
  {
    root: "service",
    template: "src/routes/auth.routes.ts.template",
    output: "src/routes/auth.routes.ts",
  },
  {
    root: "service",
    template: "src/controllers/auth.controller.ts.template",
    output: "src/controllers/auth.controller.ts",
    authVariants: ["none"],
  },
  {
    root: "service",
    template: "src/controllers/auth.controller.mongodb.ts.template",
    output: "src/controllers/auth.controller.ts",
    authVariants: ["mongodb"],
  },
  {
    root: "service",
    template: "src/controllers/auth.controller.prisma.ts.template",
    output: "src/controllers/auth.controller.ts",
    authVariants: ["prisma"],
  },
  {
    root: "service",
    template: "src/middleware/auth.middleware.ts.template",
    output: "src/middleware/auth.middleware.ts",
  },
  {
    root: "service",
    template: "src/lib/jwt.ts.template",
    output: "src/lib/jwt.ts",
  },
  {
    root: "service",
    template: "src/lib/database.ts.template",
    output: "src/lib/database.ts",
    authVariants: ["none"],
  },
  {
    root: "service",
    template: "src/lib/database.mongodb.ts.template",
    output: "src/lib/database.ts",
    authVariants: ["mongodb"],
  },
  {
    root: "service",
    template: "src/lib/database.prisma.ts.template",
    output: "src/lib/database.ts",
    authVariants: ["prisma"],
  },
  {
    root: "service",
    template: "src/models/user.model.ts.template",
    output: "src/models/user.model.ts",
    authVariants: ["mongodb"],
  },
  {
    root: "service",
    template: "prisma/schema.prisma.template",
    output: "prisma/schema.prisma",
    authVariants: ["prisma"],
  },
  {
    root: "service",
    template: "src/types/user.types.ts.template",
    output: "src/types/user.types.ts",
  },
  {
    root: "service",
    template: "src/types/express.d.ts.template",
    output: "src/types/express.d.ts",
  },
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
  { root: "service", template: "tests/health.test.ts.template", output: "tests/health.test.ts" },
  {
    root: "service",
    template: "tests/examples.test.ts.template",
    output: "tests/examples.test.ts",
  },
];

export function resolveTemplatesRoot(): string {
  const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDirectory, "..", "..", "..", "templates");
}

export function resolveTemplateRoot(root: TemplateRootName): string {
  return path.join(resolveTemplatesRoot(), root);
}
