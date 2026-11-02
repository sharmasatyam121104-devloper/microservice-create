import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";

const { app } = createApp();

describe("notification-service health", () => {
  it("returns a liveness response", async () => {
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.service).toBe("notification-service");
  });

  it("reports degraded readiness when MongoDB is not connected", async () => {
    const response = await request(app).get("/ready");

    expect(response.status).toBe(503);
    expect(response.body.status).toBe("degraded");
    expect(response.body.database).toBe("disconnected");
  });
});
