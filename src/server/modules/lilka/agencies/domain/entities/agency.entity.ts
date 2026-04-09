import {
  Column,
  Entity,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { StepEntity } from '../../../steps/domain/entities/step.entity';

@Entity()
export class AgencyEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @Column({ nullable: true })
  outputPath?: string;

  @Column({ default: 'md' })
  outputFormat!: string;

  @Column({ nullable: true })
  parentAgencyId?: string;

  @ManyToOne(
    () => AgencyEntity,
    (agency) => agency.childAgencies,
    { nullable: true },
  )
  parentAgency?: Relation<AgencyEntity>;

  @OneToMany(
    () => AgencyEntity,
    (agency) => agency.parentAgency,
  )
  childAgencies!: Relation<AgencyEntity[]>;

  @OneToMany(
    () => StepEntity,
    (step) => step.agency,
    {
      cascade: true,
    },
  )
  steps!: Relation<StepEntity>[];

  @Column({ nullable: true })
  triggerFolder?: string;

  @Column({ default: false })
  enableDirectChat!: boolean;
}
