import '@/server/shared/zod/typeorm-zod.schema';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableStringSchema, NullableUuidSchema } from '@/server/shared/zod/zod.schema';

@Entity()
@Unique('UQ_memory_profile_scope', ['scopeType', 'scopeId'])
export class MemoryProfileEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({ type: 'varchar' }, z.enum(MemoryScopeType))
  scopeType!: MemoryScopeType;

  @ZodColumn({ type: 'uuid', nullable: true }, NullableUuidSchema)
  scopeId?: UUID | null;

  @ZodColumn({ type: 'text' }, z.string().default(''))
  content!: string;

  @Column({ default: true })
  active!: boolean;

  @Column({ default: 1 })
  version!: number;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  source?: string | null;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  updatedBy?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
