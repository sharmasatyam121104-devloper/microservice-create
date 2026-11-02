import { describe, expect, it } from "vitest";
import { getDatabaseStatus, isDatabaseReady } from "../src/config/database.js";

describe("MongoDB configuration", () => {
  it("reports the disconnected state before a connection is made", () => {
    expect(getDatabaseStatus()).toBe("disconnected");
    expect(isDatabaseReady()).toBe(false);
  });
});
