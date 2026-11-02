import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExampleItemDocument } from "../src/modules/example/example.model.js";

vi.mock("../src/modules/example/example.repository.js", () => ({
  createExampleItem: vi.fn(),
  findExampleItemById: vi.fn(),
  listExampleItems: vi.fn(),
  countExampleItems: vi.fn(),
}));

const { createApp } = await import("../src/app.js");
const exampleRepository = await import("../src/modules/example/example.repository.js");

const { app } = createApp();

function createFakeItem(overrides: Partial<ExampleItemDocument> = {}): ExampleItemDocument {
  const timestamp = new Date("2026-01-01T00:00:00.000Z");

  return {
    _id: {
      toString: () => "507f1f77bcf86cd799439011",
    },
    title: "First example",
    description: "A small example document.",
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  } as unknown as ExampleItemDocument;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("example-service endpoints", () => {
  it("creates an example item", async () => {
    vi.mocked(exampleRepository.createExampleItem).mockResolvedValue(createFakeItem());

    const response = await request(app).post("/api/v1/example/items").send({
      title: "First example",
      description: "A small example document.",
    });

    expect(response.status).toBe(201);
    expect(response.body.data.title).toBe("First example");
  });

  it("rejects a missing title", async () => {
    const response = await request(app).post("/api/v1/example/items").send({
      title: "",
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns an example item by id", async () => {
    vi.mocked(exampleRepository.findExampleItemById).mockResolvedValue(createFakeItem());

    const response = await request(app).get("/api/v1/example/items/507f1f77bcf86cd799439011");

    expect(response.status).toBe(200);
    expect(response.body.data.description).toBe("A small example document.");
  });

  it("returns not found for an unknown example item", async () => {
    vi.mocked(exampleRepository.findExampleItemById).mockResolvedValue(null);

    const response = await request(app).get("/api/v1/example/items/507f1f77bcf86cd799439012");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("lists example items", async () => {
    vi.mocked(exampleRepository.listExampleItems).mockResolvedValue([createFakeItem()]);
    vi.mocked(exampleRepository.countExampleItems).mockResolvedValue(1);

    const response = await request(app).get("/api/v1/example/items");

    expect(response.status).toBe(200);
    expect(response.body.data.items).toHaveLength(1);
  });
});
