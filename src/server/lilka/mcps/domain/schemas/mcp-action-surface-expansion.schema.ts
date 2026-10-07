import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';

export const McpExpansionPaginationSchema = z
  .object({
    cursorArg: z.string().min(1),
    nextPath: z.string().min(1),
  })
  .optional();

export const McpExpansionMaterializeTemplateSchema = z.object({
  label: z.string().min(1),
  description: z.string().default(''),
  fixedArgs: z.record(z.string(), z.unknown()),
});

export const McpExpansionActionBindingSchema = z.object({
  actionId: z.string().min(1).max(64),
  executeTool: z.string().min(1).default('execute_mcp'),
  /** Overrides expansion.materialize for this action (e.g. read vs open on the same list). */
  materialize: McpExpansionMaterializeTemplateSchema.optional(),
});

export const McpActionSurfaceExpansionSchema = z.object({
  expansionId: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_-]+$/),
  listTool: z.string().min(1),
  listArgs: z.record(z.string(), z.unknown()).optional(),
  itemsPath: z.string().min(1),
  pagination: McpExpansionPaginationSchema,
  materialize: McpExpansionMaterializeTemplateSchema,
  actions: z.array(McpExpansionActionBindingSchema).min(1).max(8),
});

export const McpActionSurfaceExpansionListSchema = z.array(McpActionSurfaceExpansionSchema).max(16).nullable().optional();

export type McpActionSurfaceExpansion = z.infer<typeof McpActionSurfaceExpansionSchema>;
export type McpExpansionMaterializeTemplate = z.infer<typeof McpExpansionMaterializeTemplateSchema>;
export type McpExpansionActionBinding = z.infer<typeof McpExpansionActionBindingSchema>;

export type McpExpansionBinding = {
  mcpId: UUID;
  mcpName: string;
  expansion: McpActionSurfaceExpansion;
};
