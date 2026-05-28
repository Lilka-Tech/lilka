import { MarketplaceUserEntity } from '@server/marketplace/users/domain/entities/marketplace-user.entity';
import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { BillingCurrency } from '@/server/shared/enums/billing-currency.enum';
import { ListingStatus } from '@/server/shared/enums/marketplace/listing-status.enum';
import { ListingType } from '@/server/shared/enums/marketplace/listing-type.enum';

@Entity()
export class ListingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => MarketplaceUserEntity)
  seller!: MarketplaceUserEntity;

  @Column()
  sellerId!: string;

  @Column()
  type!: ListingType;

  @Column()
  title!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'simple-json', default: '[]' })
  tags!: string[];

  @Column({ default: 0 })
  price!: number;

  @Column({ default: BillingCurrency.USD })
  currency!: BillingCurrency;

  @Column({ default: ListingStatus.DRAFT })
  status!: ListingStatus;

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
