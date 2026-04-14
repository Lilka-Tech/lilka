import { AgentEntity } from '@server/lilka/agents/domain/entities/agent.entity';
import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';

@Entity()
export class CommandEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @ManyToOne(() => AgentEntity)
  agent!: Relation<AgentEntity>;

  @Column('text', { nullable: true })
  inputTemplate?: string;
}
