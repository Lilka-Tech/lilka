import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class MarketplaceAppearanceThemeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', unique: true })
  marketplaceId!: string;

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
}
