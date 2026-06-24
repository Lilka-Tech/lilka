import { z } from 'zod';

export const PromptVariableSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
});

export const PromptResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  projectId: z.string(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const PromptVersionResponseSchema = z.object({
  id: z.string(),
  promptId: z.string(),
  version: z.number(),
  content: z.string(),
  variables: z.array(PromptVariableSchema).nullable().optional(),
  isActive: z.boolean(),
  createdAt: z.coerce.date(),
});
