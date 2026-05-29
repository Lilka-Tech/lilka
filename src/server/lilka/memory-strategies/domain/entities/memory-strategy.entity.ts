import '@/server/shared/zod/typeorm-zod.schema';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { MemoryStrategyKind } from '@/server/shared/enums/memories/memory-strategy-kind.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableJsonObjectSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class MemoryStrategyEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: string;

  @ZodColumn({ type: 'varchar', unique: true }, z.enum(MemoryStrategyKind))
  kind!: MemoryStrategyKind;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  description!: string;

  @Column({ default: true })
  enabled!: boolean;

  @ZodColumn({ type: 'simple-json', nullable: true }, NullableJsonObjectSchema)
  config?: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
