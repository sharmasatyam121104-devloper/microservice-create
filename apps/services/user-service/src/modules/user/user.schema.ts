import { z } from "zod";

export const createUserSchema = z.object({
  email: z.email("A valid email address is required.").max(254),
  name: z.string().trim().min(1, "Name is required.").max(120),
});

export const userIdParamsSchema = z.object({
  id: z.string().regex(/^[a-fA-F0-9]{24}$/, "A valid user id is required."),
});

export const listUsersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export type CreateUserSchemaInput = z.infer<typeof createUserSchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
