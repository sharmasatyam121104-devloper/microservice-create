import type { DatabaseProvider } from "./auth-database.js";
import { toEntityName, toLowerCamelCase, toPascalCase, type ServiceNameDetails } from "./names.js";

export type TemplateContext = Record<string, string | number | boolean>;

export function renderTemplate(template: string, context: TemplateContext): string {
  let rendered = template;
  const database: DatabaseProvider | undefined =
    context.database === "mongodb" || context.database === "prisma" ? context.database : undefined;
  const isMongo = database === "mongodb";
  const isPrisma = database === "prisma";
  const conditionals: Record<string, boolean> = {
    ifDatabase: true,
    unlessDatabase: false,
    ifMongo: isMongo,
    unlessMongo: !isMongo,
    ifPrisma: isPrisma,
    unlessPrisma: !isPrisma,
    ifMongoAuth: isMongo,
    unlessMongoAuth: !isMongo,
    ifPrismaAuth: isPrisma,
    unlessPrismaAuth: !isPrisma,
    unlessAuthDatabase: database === undefined,
    ifMongodbDependency: isMongo,
    ifPrismaDependency: isPrisma,
  };

  for (const [name, enabled] of Object.entries(conditionals)) {
    rendered = rendered.replace(
      new RegExp(`\\{\\{#${name}\\}\\}([\\s\\S]*?)\\{\\{/${name}\\}\\}`, "g"),
      (_match, body: string) => (enabled ? body : ""),
    );
  }

  for (const [key, value] of Object.entries(context)) {
    rendered = rendered.replaceAll(`{{${key}}}`, String(value));
  }

  return rendered;
}

export function buildTemplateContext(
  details: ServiceNameDetails,
  port: number,
  database: DatabaseProvider,
  exposeInDev: boolean,
): TemplateContext {
  const entityName = toEntityName(details.baseName);
  const entityCamel = toLowerCamelCase(entityName);

  return {
    serviceName: details.name,
    slug: details.slug,
    shortName: details.baseName,
    packageName: details.packageName,
    directory: details.directory,
    routePrefix: details.routePrefix,
    envKey: details.envKey,
    databaseName: details.databaseName,
    port,
    database,
    hasDatabase: true,
    hasRedis: true,
    redisUrl: "redis://localhost:6379",
    exposeInDev,
    pascalName: toPascalCase(details.baseName),
    camelName: toLowerCamelCase(details.baseName),
    entityName,
    entityCamel,
    entityPascal: toPascalCase(entityName),
    entityRouter: `${entityCamel}Router`,
  };
}

export function buildModuleContext(moduleName: string): Record<string, string> {
  const normalized = moduleName.trim().toLowerCase();

  if (!/^[a-z][a-z0-9-]*$/.test(normalized)) {
    throw new Error(
      "Module names must start with a letter and contain only lowercase letters, numbers, and hyphens.",
    );
  }

  return {
    moduleName: normalized,
    moduleCamel: toLowerCamelCase(normalized),
    modulePascal: toPascalCase(normalized),
  };
}

export function replaceMarkedBlocks(
  source: string,
  blockName: string,
  replacement: string,
  filePath: string,
): string {
  const beginToken = `# BEGIN ${blockName}`;
  const endToken = `# END ${blockName}`;
  const pieces: string[] = [];
  let searchFrom = 0;
  let replacementCount = 0;

  while (true) {
    const beginIndex = source.indexOf(beginToken, searchFrom);

    if (beginIndex === -1) {
      break;
    }

    const beginLineStart = source.lastIndexOf("\n", beginIndex) + 1;
    const beginLineEnd = source.indexOf("\n", beginIndex);

    if (beginLineEnd === -1) {
      throw new Error(`Malformed ${beginToken} marker in ${filePath}.`);
    }

    const endIndex = source.indexOf(endToken, beginLineEnd);

    if (endIndex === -1) {
      throw new Error(`Missing ${endToken} marker in ${filePath}.`);
    }

    const endLineStart = source.lastIndexOf("\n", endIndex) + 1;
    const endLineEnd = source.indexOf("\n", endIndex);
    const indent = source.slice(beginLineStart, beginIndex);
    const endLine = source.slice(endLineStart, endLineEnd === -1 ? source.length : endLineEnd);
    const replacementBody = replacement.trim();

    pieces.push(source.slice(searchFrom, beginLineEnd + 1));

    if (replacementBody) {
      const indentedReplacement = replacementBody
        .split("\n")
        .map((line) => (line.length > 0 ? `${indent}${line}` : line))
        .join("\n");
      pieces.push(`${indentedReplacement}\n`);
    }

    pieces.push(endLine);
    searchFrom = endLineEnd === -1 ? source.length : endLineEnd;
    replacementCount += 1;
  }

  if (replacementCount === 0) {
    throw new Error(`Could not find ${beginToken} in ${filePath}.`);
  }

  pieces.push(source.slice(searchFrom));
  return pieces.join("");
}
