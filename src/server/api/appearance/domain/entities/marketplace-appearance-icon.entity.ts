import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class MarketplaceAppearanceIconEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', unique: true })
  marketplaceId!: string;

  @Column()
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'simple-json' })
  definition!: Record<string, unknown>;

  @Column({ type: 'simple-json' })
  assets!: Record<string, string>;

  @Column({ type: 'simple-json', nullable: true })
  fallback!: Record<string, unknown> | null;
}
