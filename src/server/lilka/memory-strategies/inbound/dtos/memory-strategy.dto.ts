import { z } from 'zod';
import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';
import type { MemoryStrategyEntity } from '../../domain/entities/memory-strategy.entity';

export const JsonRecordSchema = z.record(z.string(), z.unknown());

export const MemoryStrategyResponseSchema = z.object({
  id: z.uuid(),
  kind: z.enum(MemoryStrategyKind),
  name: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  config: JsonRecordSchema.nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export const MemoryStrategyListResponseSchema = z.array(MemoryStrategyResponseSchema);

export const UpdateMemoryStrategySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  enabled: z.boolean().optional(),
  config: JsonRecordSchema.nullable().optional(),
});

export type UpdateMemoryStrategyInput = z.infer<typeof UpdateMemoryStrategySchema>;
export type MemoryStrategyResponse = z.infer<typeof MemoryStrategyResponseSchema>;

export function toMemoryStrategyResponse(entity: MemoryStrategyEntity): MemoryStrategyResponse {
  return {
    id: entity.id,
    kind: entity.kind,
    name: entity.name,
    description: entity.description,
    enabled: entity.enabled,
    config: entity.config ?? null,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toMemoryStrategyListResponse(entities: MemoryStrategyEntity[]): MemoryStrategyResponse[] {
  return entities.map((entity) => toMemoryStrategyResponse(entity));
}
