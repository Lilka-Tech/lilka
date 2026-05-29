import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableStringSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class CommandEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  description!: string;

  @ZodColumn({ type: 'uuid' }, UuidSchema)
  agentId!: UUID;

  @ManyToOne(() => AgentEntity)
  @JoinColumn({ name: 'agentId' })
  agent!: Relation<AgentEntity>;

  @ZodColumn({ type: 'text', nullable: true }, NullableStringSchema)
  inputTemplate?: string | null;
}
