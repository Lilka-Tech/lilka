import {
  Column,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { AgencyEntity } from '@/server/modules/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/modules/agents/domain/entities/agent.entity';

@Entity()
export class StepEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(
    () => AgencyEntity,
    (agency) => agency.steps,
    { onDelete: 'CASCADE' },
  )
  agency!: Relation<AgencyEntity>;

  @ManyToOne(() => AgentEntity, { nullable: true })
  agent!: Relation<AgentEntity>;

  @ManyToOne(() => AgencyEntity, { nullable: true })
  subAgency?: Relation<AgencyEntity>;

  @Column({ nullable: true })
  numberOfReexecutions?: number;

  @Column()
  name!: string;

  @Column('text', { nullable: true })
  description?: string;

  @Column({ default: 0 })
  order!: number;

  @ManyToOne(
    () => StepEntity,
    (step) => step.parallelChildren,
    { nullable: true },
  )
  parent?: Relation<StepEntity>;

  @OneToMany(
    () => StepEntity,
    (step) => step.parent,
    { cascade: true },
  )
  parallelChildren?: Relation<StepEntity>[];
}
