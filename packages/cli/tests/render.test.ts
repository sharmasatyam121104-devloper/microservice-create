import { describe, expect, it } from "vitest";
import { normalizeServiceName } from "../src/lib/generator/names.js";
import {
  buildTemplateContext,
  renderTemplate,
  replaceMarkedBlocks,
} from "../src/lib/generator/render.js";

describe("renderTemplate", () => {
  it("keeps ifDatabase blocks only when the database is enabled", () => {
    const template =
      "keep{{#ifDatabase}} with-db{{/ifDatabase}}{{#unlessDatabase}} no-db{{/unlessDatabase}}";

    expect(renderTemplate(template, { hasDatabase: true })).toBe("keep with-db");
    expect(renderTemplate(template, { hasDatabase: false })).toBe("keep no-db");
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
    const context = buildTemplateContext(details, 4006, true, false);

    expect(context.pascalName).toBe("MyBilling");
    expect(context.camelName).toBe("myBilling");
    expect(context.port).toBe(4006);
    expect(context.hasDatabase).toBe(true);
    expect(context.exposeInDev).toBe(false);
    expect(context.serviceName).toBe("my-billing-service");
  });
});
