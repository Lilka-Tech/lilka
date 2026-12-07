import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class AgencyCatalogEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  ref!: string;

  @Column()
  name!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'varchar' })
  type!: string; // 'agent' | 'agency'

  @Column({ type: 'simple-json' })
  packageJson!: Record<string, unknown>;

  @Column({ nullable: true })
  artifactId!: string | null;

  @Column({ nullable: true })
  version!: string | null;

  @Column()
  publisherId!: string;

  @Column({ default: 0 })
  price!: number;

  @Column({ type: 'varchar', default: 'USD' })
  currency!: string;

  @Column({ type: 'varchar', default: 'draft' })
  status!: string;

  @Column({ type: 'simple-json', default: '[]' })
  tags!: string[];

  @Column({ default: 0 })
  downloadCount!: number;

  @Column({ nullable: true })
  publishedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
