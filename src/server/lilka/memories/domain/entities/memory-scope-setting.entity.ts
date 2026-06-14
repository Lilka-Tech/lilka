import '@/server/shared/zod/typeorm-zod.schema';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
@Unique('UQ_memory_scope_setting_scope', ['scopeType', 'scopeId'])
export class MemoryScopeSettingEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: string;

  @ZodColumn({ type: 'varchar' }, z.enum(MemoryScopeType))
  scopeType!: MemoryScopeType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  scopeId?: string | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  memoryStrategyId?: UUID | null;

  @Column({ default: true })
  enabled!: boolean;

  @Column({ default: 12 })
  maxContextEntries!: number;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  config?: Record<string, unknown> | null;

  @Column({ type: 'datetime', nullable: true })
  lastConsolidationAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
