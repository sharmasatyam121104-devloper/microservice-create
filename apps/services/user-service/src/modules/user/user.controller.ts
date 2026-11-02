import type { Request, Response } from "express";
import type { ApiSuccessResponse, PaginatedResult } from "@microservice-scapfold/shared-types";
import { createUserSchema, listUsersQuerySchema, userIdParamsSchema } from "./user.schema.js";
import * as userService from "./user.service.js";
import type { UserResponse } from "./user.types.js";

export async function createUser(request: Request, response: Response): Promise<void> {
  const input = createUserSchema.parse(request.body);
  const user = await userService.createUser(input);
  const body: ApiSuccessResponse<UserResponse> = { data: user };

  response.status(201).json(body);
}

export async function getUserById(request: Request, response: Response): Promise<void> {
  const params = userIdParamsSchema.parse(request.params);
  const user = await userService.getUserById(params.id);
  const body: ApiSuccessResponse<UserResponse> = { data: user };

  response.status(200).json(body);
}

export async function listUsers(request: Request, response: Response): Promise<void> {
  const query = listUsersQuerySchema.parse(request.query);
  const result = await userService.listUsers(query.limit, query.offset);
  const body: ApiSuccessResponse<PaginatedResult<UserResponse>> = { data: result };

  response.status(200).json(body);
}
