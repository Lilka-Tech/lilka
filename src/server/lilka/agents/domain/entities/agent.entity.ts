import type { UUID } from '@/server/shared/types/uuid';
import '@/server/shared/zod/typeorm-zod.schema';
import { Entity, JoinTable, ManyToMany, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ZodColumn, ZodProperty } from 'typeorm-zod';
import { z } from 'zod';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableStringSchema } from '@/server/shared/zod/zod.schema';

@Entity()
export class AgentEntity {
  @PrimaryGeneratedColumn('uuid')
  @ZodProperty(UuidSchema)
  id!: UUID;

  @ZodColumn({}, z.string().min(1))
  name!: string;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  description!: string;

  @ZodColumn({ nullable: true }, NullableStringSchema)
  emoji?: string | null;

  @ZodColumn({ type: 'text' }, z.string().min(1))
  systemPrompt!: string;

  @ZodColumn({ type: 'varchar', default: AgentCapabilityMode.DIRECT }, z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT))
  toolUseMode!: AgentCapabilityMode;

  @ZodColumn({ type: 'varchar', default: AgentCapabilityMode.DIRECT }, z.enum(AgentCapabilityMode).default(AgentCapabilityMode.DIRECT))
  skillUseMode!: AgentCapabilityMode;

  @ManyToOne(() => ModelEntity, { nullable: true })
  model?: Relation<ModelEntity> | null;

  @ManyToMany(() => SkillEntity)
  @JoinTable({
    name: 'agent_skills',
    joinColumn: { name: 'agentId', referencedColumnName: 'id', foreignKeyConstraintName: 'FK_agent_skills_agent' },
    inverseJoinColumn: { name: 'skillId', referencedColumnName: 'id', foreignKeyConstraintName: 'FK_agent_skills_skill' },
  })
  skills!: Relation<SkillEntity>[];

  @ZodColumn({ type: 'float', nullable: true }, z.number().nullable().optional())
  temperature?: number | null;

  @ZodColumn({ nullable: true }, z.number().int().positive().nullable().optional())
  maxTokens?: number | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().nullable().optional())
  topP?: number | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().nullable().optional())
  presencePenalty?: number | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().nullable().optional())
  frequencyPenalty?: number | null;

  @ZodColumn({ type: 'float', nullable: true }, z.number().min(0).max(1).nullable().optional())
  reasoningEffort?: number | null;

  @OneToMany('ToolCallPermissionEntity', (permission: { agent: AgentEntity }) => permission.agent)
  // biome-ignore lint/suspicious/noExplicitAny: String target avoids an entity import cycle while preserving the loaded relation shape.
  toolCallPermissions!: Relation<any>[];
}
