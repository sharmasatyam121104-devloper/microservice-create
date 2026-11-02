import { z } from "zod";

export const createExampleSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(120),
  description: z.string().trim().max(500).default(""),
});

export const exampleIdParamsSchema = z.object({
  id: z.string().regex(/^[a-fA-F0-9]{24}$/, "A valid example id is required."),
});

export const listExamplesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});
