import { Column, Entity, JoinTable, ManyToMany, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';

@Entity()
export class AgentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @Column({ nullable: true })
  emoji?: string | null;

  @Column('text')
  systemPrompt!: string;

  @ManyToOne(() => ModelEntity, { nullable: true })
  model?: Relation<ModelEntity>;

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
