import { UserModel, type UserDocument } from "./user.model.js";
import type { CreateUserInput } from "./user.types.js";

export async function createUser(input: CreateUserInput): Promise<UserDocument> {
  return UserModel.create(input);
}

export async function findUserById(userId: string): Promise<UserDocument | null> {
  return UserModel.findById(userId);
}

export async function listUsers(limit: number, offset: number): Promise<UserDocument[]> {
  return UserModel.find().sort({ createdAt: -1 }).skip(offset).limit(limit);
}

export async function countUsers(): Promise<number> {
  return UserModel.countDocuments();
}
