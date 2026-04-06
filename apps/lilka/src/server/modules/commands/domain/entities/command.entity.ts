import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { AgentEntity } from '../../../agents/domain/entities/agent.entity';

@Entity()
export class CommandEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @ManyToOne(() => AgentEntity)
  agent!: AgentEntity;

  @Column('text', { nullable: true })
  inputTemplate?: string;
}
