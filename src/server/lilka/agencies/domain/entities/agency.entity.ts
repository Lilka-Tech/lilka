import { Column, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, type Relation } from 'typeorm';

@Entity()
export class AgencyEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column('text')
  description!: string;

  @Column({ nullable: true })
  emoji?: string | null;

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

  @Column({ nullable: true })
  triggerFolder?: string;

  @Column({ default: false })
  enableDirectChat!: boolean;
}
