import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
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

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
