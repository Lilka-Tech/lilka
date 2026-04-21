import { Column, Entity, JoinTable, ManyToMany, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { AgentToolPermissionEntity } from './agent-tool-permission.entity';

@Entity()
export class AgentEntity {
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
  @JoinTable({
    name: 'agent_skills',
    joinColumn: { name: 'agentId', referencedColumnName: 'id', foreignKeyConstraintName: 'FK_agent_skills_agent' },
    inverseJoinColumn: { name: 'skillId', referencedColumnName: 'id', foreignKeyConstraintName: 'FK_agent_skills_skill' },
  })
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
