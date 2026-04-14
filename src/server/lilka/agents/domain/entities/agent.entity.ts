import {
  Column,
  Entity,
  JoinTable,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import type { GenerationConfigFields } from '@/server/shared/domain/types/generation-config.type';
import { AgentToolPermissionEntity } from './agent-tool-permission.entity';

@Entity()
export class AgentEntity implements GenerationConfigFields {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @Column('text')
  systemPrompt!: string;

  @ManyToOne(() => ModelEntity, { nullable: true })
  model?: Relation<ModelEntity>;

  @OneToMany(
    () => AgentToolPermissionEntity,
    (permission) => permission.agent,
  )
  toolPermissions!: Relation<AgentToolPermissionEntity>[];

  @ManyToMany(() => SkillEntity)
  @JoinTable()
  skills!: Relation<SkillEntity>[];

  @Column({ type: 'float', nullable: true })
  temperature?: number;

  @Column({ nullable: true })
  maxTokens?: number;

  @Column({ type: 'float', nullable: true })
  topP?: number;

  @Column({ type: 'float', nullable: true })
  presencePenalty?: number;

  @Column({ type: 'float', nullable: true })
  frequencyPenalty?: number;
}
