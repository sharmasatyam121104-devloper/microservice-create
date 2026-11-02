import { ExampleItemModel, type ExampleItemDocument } from "./example.model.js";
import type { CreateExampleInput } from "./example.types.js";

export async function createExampleItem(input: CreateExampleInput): Promise<ExampleItemDocument> {
  return ExampleItemModel.create(input);
}

export async function findExampleItemById(exampleId: string): Promise<ExampleItemDocument | null> {
  return ExampleItemModel.findById(exampleId);
}

export async function listExampleItems(
  limit: number,
  offset: number,
): Promise<ExampleItemDocument[]> {
  return ExampleItemModel.find().sort({ createdAt: -1 }).skip(offset).limit(limit);
}

export async function countExampleItems(): Promise<number> {
  return ExampleItemModel.countDocuments();
}
