import '@/server/shared/zod/typeorm-zod.schema';
import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, Unique, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { MemoryStrategyEntity } from '@/server/lilka/memory-strategies/domain/entities/memory-strategy.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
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
  memoryStrategyId?: string | null;

  @ManyToOne(() => MemoryStrategyEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'memoryStrategyId' })
  memoryStrategy?: Relation<MemoryStrategyEntity> | null;

  @Column({ default: true })
  enabled!: boolean;

  @Column({ default: 12 })
  maxContextEntries!: number;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  config?: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
