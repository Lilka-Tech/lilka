import { CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { z } from 'zod';
import type { UUID } from '@/server/shared/types/uuid';
import { ZodColumn, ZodProperty } from '@/server/shared/zod/entity-zod';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';

export type AcpProfileMode = 'default' | 'isolated' | 'auth_overlay';

export type AcpDiscoveredModel = {
  slug: string;
  name: string;
  optionId: string;
};

const AcpDiscoveredModelSchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  optionId: z.string().min(1),
});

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

  @ZodColumn({ type: 'varchar', nullable: true, default: 'default' }, z.enum(['default', 'isolated', 'auth_overlay']).optional())
  profileMode?: AcpProfileMode;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().nullable().optional())
  managedHomeDir?: string | null;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().nullable().optional())
  sharedHomeDir?: string | null;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().nullable().optional())
  continuationKey?: string | null;

  @ZodColumn({ type: 'varchar', nullable: true }, z.string().nullable().optional())
  authLabel?: string | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.array(AcpDiscoveredModelSchema).nullable().optional())
  discoveredModels?: AcpDiscoveredModel[] | null;

  @ZodColumn({ type: 'simple-json', nullable: true }, z.array(z.record(z.string(), z.unknown())).nullable().optional())
  discoveredConfigOptions?: Array<Record<string, unknown>> | null;

  @ZodColumn({ nullable: true, type: 'datetime' }, z.coerce.date().nullable().optional())
  modelsDiscoveredAt?: Date | null;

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
