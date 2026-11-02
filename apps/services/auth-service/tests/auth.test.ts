import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const { app } = createApp();

describe("auth-service", () => {
  it("returns a liveness response", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.service).toBe("auth-service");
  });

  it("returns readiness without a database dependency", async () => {
    const response = await request(app).get("/ready");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
  });

  it("returns the auth module status", async () => {
    const response = await request(app).get("/api/v1/auth/status");

    expect(response.status).toBe(200);
    expect(response.body.data.service).toBe("auth-service");
    expect(response.body.data.status).toBe("ready");
  });

  it("returns a consistent not-found response", async () => {
    const response = await request(app).get("/api/v1/auth/unknown");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });
});
