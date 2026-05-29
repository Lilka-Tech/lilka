import '@/server/shared/zod/typeorm-zod.schema';
import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { MemoryStrategyEntity } from '@/server/lilka/memory-strategies/domain/entities/memory-strategy.entity';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema, NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class MemoryEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(MemoryScopeType))
  scopeType!: MemoryScopeType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  scopeId?: UUID | null;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  memoryStrategyId?: UUID | null;

  @ManyToOne(() => MemoryStrategyEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'memoryStrategyId' })
  memoryStrategy?: Relation<MemoryStrategyEntity> | null;

  @ZodColumn({}, z.string().min(1))
  title!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  content!: string;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.array(z.string()).nullable().optional())
  tags?: string[] | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  metadata?: Record<string, unknown> | null;

  @Column({ default: true })
  active!: boolean;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  source?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
