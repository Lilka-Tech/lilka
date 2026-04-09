import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { AgencyEntity } from '@/server/modules/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/modules/lilka/agents/domain/entities/agent.entity';

@Entity()
export class StepEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  agencyId!: string;

  @ManyToOne(
    () => AgencyEntity,
    (agency) => agency.steps,
    { onDelete: 'CASCADE' },
  )
  @JoinColumn({ name: 'agencyId' })
  agency!: Relation<AgencyEntity>;

  @Column({ nullable: true })
  agentId?: string;

  @ManyToOne(() => AgentEntity, { nullable: true })
  @JoinColumn({ name: 'agentId' })
  agent!: Relation<AgentEntity>;

  @Column({ nullable: true })
  subAgencyId?: string;

  @ManyToOne(() => AgencyEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'subAgencyId' })
  subAgency?: Relation<AgencyEntity>;

  @Column({ nullable: true })
  numberOfReexecutions?: number;

  @Column({ default: false })
  isQualityGate!: boolean;

  @Column({ type: 'uuid', nullable: true })
  returnToStepId?: string;

  @ManyToOne(() => StepEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'returnToStepId' })
  returnToStep?: Relation<StepEntity>;

  @Column({ default: 3 })
  maxRetries!: number;

  @Column()
  name!: string;

  @Column('text', { nullable: true })
  description?: string;

  @Column({ default: 0 })
  order!: number;

  @Column({ nullable: true })
  parentId?: string;

  @ManyToOne(
    () => StepEntity,
    (step) => step.parallelChildren,
    { nullable: true },
  )
  @JoinColumn({ name: 'parentId' })
  parent?: Relation<StepEntity>;

  @OneToMany(
    () => StepEntity,
    (step) => step.parent,
    { cascade: true },
  )
  parallelChildren?: Relation<StepEntity>[];
}
