import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type AssetType = 'agent' | 'agency' | 'theme' | 'iconTheme' | 'skill' | 'mcp';
export type AssetOrigin = 'local' | 'marketplace' | 'forked';

@Entity()
export class ProjectAssetEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  projectId!: string;

  @Column({ type: 'varchar' })
  assetType!: AssetType;

  @Column()
  assetId!: string;

  @Column({ type: 'varchar', default: 'local' })
  origin!: AssetOrigin;

  @Column({ nullable: true })
  sourceListingId?: string | null;

  @Column({ nullable: true })
  addedById?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
