import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['ref', 'userId'], { unique: true })
export class CatalogEntitlementEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  ref!: string;

  @Column()
  userId!: string;

  @Column({ type: 'varchar', default: 'share' })
  source!: string;

  @CreateDateColumn()
  grantedAt!: Date;
}
