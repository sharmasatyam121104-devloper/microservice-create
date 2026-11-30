import { describe, expect, it } from "vitest";
import { normalizeServiceName } from "../src/lib/generator/names.js";
import {
  buildTemplateContext,
  renderTemplate,
  replaceMarkedBlocks,
} from "../src/lib/generator/render.js";

describe("renderTemplate", () => {
  it("keeps only the selected database provider blocks", () => {
    const template =
      "keep{{#ifMongo}} mongo{{/ifMongo}}{{#ifPrisma}} prisma{{/ifPrisma}}{{#ifDatabase}} db{{/ifDatabase}}{{#unlessDatabase}} no-db{{/unlessDatabase}}";

    expect(renderTemplate(template, { database: "mongodb" })).toBe("keep mongo db");
    expect(renderTemplate(template, { database: "prisma" })).toBe("keep prisma db");
  });

  it("replaces every variable", () => {
    expect(renderTemplate("{{name}} on {{port}}", { name: "billing", port: 4006 })).toBe(
      "billing on 4006",
    );
  });
});

describe("replaceMarkedBlocks", () => {
  const source = ["first", "# BEGIN EXAMPLE", "old content", "# END EXAMPLE", "last", ""].join(
    "\n",
  );

  it("replaces the marked region and keeps the markers", () => {
    const result = replaceMarkedBlocks(source, "EXAMPLE", "new content", "file.txt");

    expect(result).toContain("# BEGIN EXAMPLE\nnew content\n# END EXAMPLE");
    expect(result).not.toContain("old content");
    expect(result.startsWith("first\n")).toBe(true);
    expect(result.endsWith("\nlast\n")).toBe(true);
  });

  it("indents replacement lines to the marker indentation", () => {
    const indented = "root:\n  # BEGIN EXAMPLE\n  old\n  # END EXAMPLE\n";
    const result = replaceMarkedBlocks(indented, "EXAMPLE", "a\nb", "file.txt");

    expect(result).toContain("  # BEGIN EXAMPLE\n  a\n  b\n  # END EXAMPLE");
  });

  it("clears the block when the replacement is empty", () => {
    const result = replaceMarkedBlocks(source, "EXAMPLE", "  ", "file.txt");

    expect(result).toContain("# BEGIN EXAMPLE\n# END EXAMPLE");
    expect(result).not.toContain("new content");
  });

  it("throws when the marker is missing", () => {
    expect(() => replaceMarkedBlocks("nothing here", "EXAMPLE", "x", "file.txt")).toThrow(
      "Could not find # BEGIN EXAMPLE",
    );
  });
});

describe("buildTemplateContext", () => {
  it("exposes naming variants for templates", () => {
    const details = normalizeServiceName("my-billing");
    const context = buildTemplateContext(details, 4006, "mongodb", false);

    expect(context.pascalName).toBe("MyBilling");
    expect(context.camelName).toBe("myBilling");
    expect(context.entityName).toBe("my-billing");
    expect(context.entityPascal).toBe("MyBilling");
    expect(context.entityRouter).toBe("myBillingRouter");
    expect(context.port).toBe(4006);
    expect(context.database).toBe("mongodb");
    expect(context.hasRedis).toBe(true);
    expect(context.redisUrl).toBe("redis://localhost:6379");
    expect(context.exposeInDev).toBe(false);
    expect(context.serviceName).toBe("my-billing-service");
  });
});
