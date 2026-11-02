import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExampleItemRecord } from "../src/modules/example/example.types.js";

vi.mock("../src/modules/example/example.repository.js", () => ({
  createExampleItem: vi.fn(),
  findExampleItemById: vi.fn(),
  listExampleItems: vi.fn(),
  countExampleItems: vi.fn(),
}));

const { createApp } = await import("../src/app.js");
const exampleRepository = await import("../src/modules/example/example.repository.js");

const { app } = createApp();
const exampleId = "507f1f77bcf86cd799439011";
const missingExampleId = "507f1f77bcf86cd799439012";

function createFakeItem(overrides: Partial<ExampleItemRecord> = {}): ExampleItemRecord {
  const timestamp = new Date("2026-01-01T00:00:00.000Z");

  return {
    id: exampleId,
    title: "First example",
    description: "A small example document.",
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("notification-service endpoints", () => {
  it("creates an example item", async () => {
    vi.mocked(exampleRepository.createExampleItem).mockResolvedValue(createFakeItem());

    const response = await request(app).post("/api/v1/notification/items").send({
      title: "First example",
      description: "A small example document.",
    });

    expect(response.status).toBe(201);
    expect(response.body.data.title).toBe("First example");
  });

  it("rejects a missing title", async () => {
    const response = await request(app).post("/api/v1/notification/items").send({
      title: "",
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns an example item by id", async () => {
    vi.mocked(exampleRepository.findExampleItemById).mockResolvedValue(createFakeItem());

    const response = await request(app).get(`/api/v1/notification/items/${exampleId}`);

    expect(response.status).toBe(200);
    expect(response.body.data.description).toBe("A small example document.");
  });

  it("returns not found for an unknown example item", async () => {
    vi.mocked(exampleRepository.findExampleItemById).mockResolvedValue(null);

    const response = await request(app).get(`/api/v1/notification/items/${missingExampleId}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("lists example items", async () => {
    vi.mocked(exampleRepository.listExampleItems).mockResolvedValue([createFakeItem()]);
    vi.mocked(exampleRepository.countExampleItems).mockResolvedValue(1);

    const response = await request(app).get("/api/v1/notification/items");

    expect(response.status).toBe(200);
    expect(response.body.data.items).toHaveLength(1);
  });
});
