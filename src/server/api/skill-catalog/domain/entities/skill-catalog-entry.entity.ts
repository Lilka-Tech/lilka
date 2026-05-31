import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class SkillCatalogEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  ref!: string;

  @Column()
  name!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'varchar' })
  source!: string;

  @Column({ type: 'simple-json', nullable: true })
  files!: Array<{ path: string; content: string }> | null;

  @Column({ type: 'simple-json', nullable: true })
  scripts!: Array<{ name: string; description?: string; args?: Record<string, string> }> | null;

  @Column({ nullable: true })
  artifactId!: string | null;

  @Column({ nullable: true })
  version!: string | null;

  @Column({ nullable: true })
  publisherId!: string | null;

  @Column({ default: 0 })
  price!: number;

  @Column({ type: 'varchar', default: 'USD' })
  currency!: string;

  @Column({ type: 'varchar', default: 'published' })
  status!: string;

  @Column({ type: 'simple-json', default: '[]' })
  tags!: string[];

  @Column({ default: 0 })
  downloadCount!: number;

  @Column({ nullable: true })
  publishedAt!: Date | null;

  @Column({ nullable: true })
  lastIndexedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
