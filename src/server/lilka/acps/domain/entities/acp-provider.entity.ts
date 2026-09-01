import { CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

@Entity()
export class AcpProviderEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({}, z.string().min(1))
  command!: string;

  @ZodColumn({ type: 'simple-array', nullable: true }, z.array(z.string()).optional())
  args?: string[];

  @ZodColumn({ type: 'simple-json', nullable: true }, z.record(z.string(), z.string()).optional())
  envData?: Record<string, string>;

  @ZodColumn({ nullable: true }, z.string().optional())
  registryId?: string;

  @ZodColumn({ nullable: true }, z.enum(['ok', 'error']).nullable().optional())
  lastTestStatus?: 'ok' | 'error' | null;

  @ZodColumn({ nullable: true }, z.string().nullable().optional())
  lastTestError?: string | null;

  @ZodColumn({ nullable: true, type: 'datetime' }, z.coerce.date().nullable().optional())
  lastTestedAt?: Date | null;

  @ZodColumn({ nullable: true }, z.string().optional())
  installedVersion?: string;

  @ZodColumn({ nullable: true, type: 'int' }, z.number().int().positive().nullable().optional())
  lastObservedContextWindow?: number | null;

  @ZodColumn({ nullable: true }, z.string().nullable().optional())
  lastObservedContextSignature?: string | null;

  @ZodColumn({ nullable: true, type: 'datetime' }, z.coerce.date().nullable().optional())
  contextWindowObservedAt?: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
