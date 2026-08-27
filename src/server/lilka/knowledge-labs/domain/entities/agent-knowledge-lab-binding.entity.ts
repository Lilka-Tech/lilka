import { Column, CreateDateColumn, Entity, Index, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabEntity } from './knowledge-lab.entity';

@Entity()
@Index(['agentId', 'labId'], { unique: true })
export class AgentKnowledgeLabBindingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: UUID;

  @Column({ type: 'uuid' })
  agentId!: UUID;

  @Column({ type: 'uuid' })
  labId!: UUID;

  @Column({ type: 'varchar', nullable: true })
  createdBy?: string | null;

  @ManyToOne(
    () => AgentEntity,
    (agent) => agent.knowledgeLabBindings,
    { onDelete: 'CASCADE' },
  )
  agent!: Relation<AgentEntity>;

  @ManyToOne(() => KnowledgeLabEntity, { onDelete: 'CASCADE' })
  lab!: Relation<KnowledgeLabEntity>;

  @CreateDateColumn()
  createdAt!: Date;
}
