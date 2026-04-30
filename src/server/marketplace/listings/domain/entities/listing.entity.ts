import { MarketplaceUserEntity } from '@server/marketplace/users/domain/entities/marketplace-user.entity';
import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity()
export class ListingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => MarketplaceUserEntity)
  seller!: MarketplaceUserEntity;

  @Column()
  sellerId!: string;

  @Column()
  type!: 'agency' | 'agent' | 'skill' | 'theme' | 'iconTheme';

  @Column()
  title!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'simple-json', default: '[]' })
  tags!: string[];

  @Column({ default: 0 })
  price!: number;

  @Column({ default: 'usd' })
  currency!: string;

  @Column({ default: 'draft' })
  status!: 'draft' | 'published' | 'unlisted';

  @Column({ type: 'simple-json' })
  packageJson!: Record<string, unknown>;

  @Column({ default: 0 })
  downloadCount!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @Column({ nullable: true })
  publishedAt!: Date | null;
}
