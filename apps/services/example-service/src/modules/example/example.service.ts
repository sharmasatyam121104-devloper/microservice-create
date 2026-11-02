import { NotFoundError } from "@microservice-scapfold/errors";
import type { PaginatedResult } from "@microservice-scapfold/shared-types";
import type { ExampleItemDocument } from "./example.model.js";
import * as exampleRepository from "./example.repository.js";
import type { CreateExampleInput, ExampleItem } from "./example.types.js";

function toExampleItem(item: ExampleItemDocument): ExampleItem {
  return {
    id: item._id.toString(),
    title: item.title,
    description: item.description,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

export async function createExampleItem(input: CreateExampleInput): Promise<ExampleItem> {
  const item = await exampleRepository.createExampleItem(input);
  return toExampleItem(item);
}

export async function getExampleItemById(exampleId: string): Promise<ExampleItem> {
  const item = await exampleRepository.findExampleItemById(exampleId);

  if (!item) {
    throw new NotFoundError("Example item not found.");
  }

  return toExampleItem(item);
}

export async function listExampleItems(
  limit: number,
  offset: number,
): Promise<PaginatedResult<ExampleItem>> {
  const [items, total] = await Promise.all([
    exampleRepository.listExampleItems(limit, offset),
    exampleRepository.countExampleItems(),
  ]);

  return {
    items: items.map((item) => toExampleItem(item)),
    total,
    limit,
    offset,
  };
}
