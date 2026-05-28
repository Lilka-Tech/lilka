import { z } from 'zod';
import type { ToolEntity } from '../../domain/entities/tool.entity';
import type { ToolGroupEntity } from '../../domain/entities/tool-group.entity';
import type { ToolGroupWithTools } from '../../domain/repositories/tool.repository';

export const QueryToolByIdInput = z.string();
export const QueryToolGroupBySlugInput = z.string();

export const ToolResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
    description: z.string().min(1),
    source: z.string().min(1),
    parametersSchema: z.record(z.string(), z.any()).nullable().optional(),
    isActive: z.boolean().optional(),
    version: z.string().nullable().optional(),
    groupId: z.string().nullable().optional(),
    group: z
      .object({
        id: z.uuid(),
        name: z.string(),
        slug: z.string(),
        icon: z.string().nullable(),
      })
      .nullable()
      .optional(),
  })
  .loose();

export const ToolListResponseSchema = ToolResponseSchema.array();
export const ToolGroupResponseSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().min(1),
  icon: z.string().nullable(),
  tools: ToolResponseSchema.array(),
});

export const ToolGroupListResponseSchema = ToolGroupResponseSchema.array();

export type ToolResponse = z.infer<typeof ToolResponseSchema>;
export type ToolGroupResponse = z.infer<typeof ToolGroupResponseSchema>;

export function toToolResponse(entity: ToolEntity): ToolResponse {
  return {
    id: entity.id,
    name: entity.name,
    description: entity.description,
    source: entity.source,
    parametersSchema: entity.parametersSchema ?? null,
    groupId: entity.groupId ?? null,
    group: entity.group
      ? {
          id: entity.group.id,
          name: entity.group.name,
          slug: entity.group.slug,
          icon: entity.group.icon ?? null,
        }
      : null,
  };
}

export function toToolListResponse(entities: ToolEntity[]): ToolResponse[] {
  return entities.map((entity) => toToolResponse(entity));
}

export function toToolGroupResponse(entity: ToolGroupEntity | ToolGroupWithTools): ToolGroupResponse {
  const tools = 'tools' in entity ? entity.tools : [];
  return {
    id: entity.id,
    name: entity.name,
    slug: entity.slug,
    description: entity.description,
    icon: entity.icon ?? null,
    tools: (tools ?? []).map((tool) => toToolResponse(tool)),
  };
}

export function toToolGroupListResponse(entities: Array<ToolGroupEntity | ToolGroupWithTools>): ToolGroupResponse[] {
  return entities.map((entity) => toToolGroupResponse(entity));
}
