import { ExampleItemModel, type ExampleItemDocument } from "./example.model.js";
import type { CreateExampleInput, ExampleItemRecord } from "./example.types.js";

function toRecord(item: ExampleItemDocument): ExampleItemRecord {
  return {
    id: item._id.toString(),
    title: item.title,
    description: item.description,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export async function createExampleItem(input: CreateExampleInput): Promise<ExampleItemRecord> {
  const item = await ExampleItemModel.create(input);
  return toRecord(item);
}

export async function findExampleItemById(exampleId: string): Promise<ExampleItemRecord | null> {
  const item = await ExampleItemModel.findById(exampleId);
  return item ? toRecord(item) : null;
}

export async function listExampleItems(
  limit: number,
  offset: number,
): Promise<ExampleItemRecord[]> {
  const items = await ExampleItemModel.find().sort({ createdAt: -1 }).skip(offset).limit(limit);

  return items.map((item) => toRecord(item));
}

export async function countExampleItems(): Promise<number> {
  return ExampleItemModel.countDocuments();
}
