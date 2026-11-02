import type { Request, Response } from "express";
import type { ApiSuccessResponse, PaginatedResult } from "@microservice-scapfold/shared-types";
import {
  createExampleSchema,
  exampleIdParamsSchema,
  listExamplesQuerySchema,
} from "./example.schema.js";
import * as exampleService from "./example.service.js";
import type { ExampleItem } from "./example.types.js";

export async function createExampleItem(request: Request, response: Response): Promise<void> {
  const input = createExampleSchema.parse(request.body);
  const item = await exampleService.createExampleItem(input);
  const body: ApiSuccessResponse<ExampleItem> = { data: item };

  response.status(201).json(body);
}

export async function getExampleItemById(request: Request, response: Response): Promise<void> {
  const params = exampleIdParamsSchema.parse(request.params);
  const item = await exampleService.getExampleItemById(params.id);
  const body: ApiSuccessResponse<ExampleItem> = { data: item };

  response.status(200).json(body);
}

export async function listExampleItems(request: Request, response: Response): Promise<void> {
  const query = listExamplesQuerySchema.parse(request.query);
  const result = await exampleService.listExampleItems(query.limit, query.offset);
  const body: ApiSuccessResponse<PaginatedResult<ExampleItem>> = { data: result };

  response.status(200).json(body);
}
