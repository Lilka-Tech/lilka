import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class AgencyVersionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  agencyId!: string;

  @Column()
  versionLabel!: string;

  @Column()
  message!: string;

  @Column()
  authorName!: string;

  @Column({ type: 'text' })
  snapshotJson!: string;

  @Column({ type: 'integer', default: 0 })
  runCount!: number;

  @Column({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;

  @Column({ default: false })
  isCurrent!: boolean;
}
