import { ConflictError, NotFoundError } from "@microservice-scapfold/errors";
import type { PaginatedResult } from "@microservice-scapfold/shared-types";
import type { UserDocument } from "./user.model.js";
import * as userRepository from "./user.repository.js";
import type { CreateUserInput, UserResponse } from "./user.types.js";

function toUserResponse(user: UserDocument): UserResponse {
  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }

  return (error as { code?: unknown }).code === 11000;
}

export async function createUser(input: CreateUserInput): Promise<UserResponse> {
  try {
    const user = await userRepository.createUser(input);
    return toUserResponse(user);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new ConflictError("A user with this email address already exists.");
    }

    throw error;
  }
}

export async function getUserById(userId: string): Promise<UserResponse> {
  const user = await userRepository.findUserById(userId);

  if (!user) {
    throw new NotFoundError("User not found.");
  }

  return toUserResponse(user);
}

export async function listUsers(
  limit: number,
  offset: number,
): Promise<PaginatedResult<UserResponse>> {
  const [users, total] = await Promise.all([
    userRepository.listUsers(limit, offset),
    userRepository.countUsers(),
  ]);

  return {
    items: users.map((user) => toUserResponse(user)),
    total,
    limit,
    offset,
  };
}
