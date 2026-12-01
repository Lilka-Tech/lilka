import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('marketplace_installation')
@Index(['catalog', 'artifactType', 'catalogId', 'projectScope'], { unique: true })
export class MarketplaceInstallationEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() catalog!: 'public' | 'paid';
  @Column() artifactType!: 'agent' | 'agency' | 'skill' | 'plugin' | 'theme' | 'iconTheme' | 'tool' | 'toolPack' | 'hook';
  @Column() catalogId!: string;
  @Column() version!: string;
  @Column() digest!: string;
  @Column({ default: 'personal' }) projectScope!: string;
  @Column({ type: 'simple-json', nullable: true }) target!: Record<string, unknown> | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
