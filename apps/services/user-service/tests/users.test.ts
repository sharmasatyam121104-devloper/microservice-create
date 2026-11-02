import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserDocument } from "../src/modules/user/user.model.js";

vi.mock("../src/modules/user/user.repository.js", () => ({
  createUser: vi.fn(),
  findUserById: vi.fn(),
  listUsers: vi.fn(),
  countUsers: vi.fn(),
}));

const { createApp } = await import("../src/app.js");
const userRepository = await import("../src/modules/user/user.repository.js");

const { app } = createApp();

function createFakeUser(overrides: Partial<UserDocument> = {}): UserDocument {
  const timestamp = new Date("2026-01-01T00:00:00.000Z");

  return {
    _id: {
      toString: () => "507f1f77bcf86cd799439011",
    },
    email: "ada@example.com",
    name: "Ada Lovelace",
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  } as unknown as UserDocument;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("user-service endpoints", () => {
  it("creates a user", async () => {
    vi.mocked(userRepository.createUser).mockResolvedValue(createFakeUser());

    const response = await request(app).post("/api/v1/users").send({
      email: "ada@example.com",
      name: "Ada Lovelace",
    });

    expect(response.status).toBe(201);
    expect(response.body.data.id).toBe("507f1f77bcf86cd799439011");
    expect(response.body.data.email).toBe("ada@example.com");
  });

  it("rejects invalid user input", async () => {
    const response = await request(app).post("/api/v1/users").send({
      email: "not-an-email",
      name: "",
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns a user by id", async () => {
    vi.mocked(userRepository.findUserById).mockResolvedValue(createFakeUser());

    const response = await request(app).get("/api/v1/users/507f1f77bcf86cd799439011");

    expect(response.status).toBe(200);
    expect(response.body.data.name).toBe("Ada Lovelace");
  });

  it("returns not found for an unknown user", async () => {
    vi.mocked(userRepository.findUserById).mockResolvedValue(null);

    const response = await request(app).get("/api/v1/users/507f1f77bcf86cd799439012");

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("lists users with pagination metadata", async () => {
    vi.mocked(userRepository.listUsers).mockResolvedValue([createFakeUser()]);
    vi.mocked(userRepository.countUsers).mockResolvedValue(1);

    const response = await request(app).get("/api/v1/users?limit=10&offset=0");

    expect(response.status).toBe(200);
    expect(response.body.data.items).toHaveLength(1);
    expect(response.body.data.total).toBe(1);
    expect(response.body.data.limit).toBe(10);
  });

  it("returns a consistent response for an invalid user id", async () => {
    const response = await request(app).get("/api/v1/users/not-an-object-id");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});
