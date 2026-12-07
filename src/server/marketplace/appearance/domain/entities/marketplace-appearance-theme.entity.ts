import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class MarketplaceAppearanceThemeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', unique: true })
  marketplaceId!: string;

  @Column({ nullable: true })
  artifactId!: string | null;

  @Column({ nullable: true })
  version!: string | null;

  @Column()
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'simple-json' })
  tokens!: Record<string, string>;

  @Column({ type: 'simple-json', nullable: true })
  background!: Record<string, unknown> | null;

  @Column({ type: 'simple-json', nullable: true })
  ui!: Record<string, unknown> | null;

  @Column({ type: 'simple-json', nullable: true })
  editor!: Record<string, unknown> | null;

  @Column({ type: 'simple-json', nullable: true })
  preview!: Record<string, unknown> | null;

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

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
