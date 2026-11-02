import { Schema, model, type HydratedDocument } from "mongoose";

export interface ExampleItemFields {
  title: string;
  description: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ExampleItemDocument = HydratedDocument<ExampleItemFields>;

const exampleItemSchema = new Schema<ExampleItemFields>(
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

export const ExampleItemModel = model<ExampleItemFields>(
  "ExampleItem",
  exampleItemSchema,
  "example_items",
);
