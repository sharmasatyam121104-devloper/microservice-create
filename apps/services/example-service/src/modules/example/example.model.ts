import { Schema, model, type HydratedDocument } from "mongoose";

export interface ExampleItemRecord {
  title: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ExampleItemDocument = HydratedDocument<ExampleItemRecord>;

const exampleItemSchema = new Schema<ExampleItemRecord>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

exampleItemSchema.index({ createdAt: -1 });

export const ExampleItemModel = model<ExampleItemRecord>(
  "ExampleItem",
  exampleItemSchema,
  "example_items",
);
