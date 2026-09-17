import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { GuideAudience, GuideKind, GuideLoading, GuideMatchers, GuideSourceType } from '../guide.types';

export type GuideRevisionSnapshot = {
  name: string;
  description: string;
  kind: GuideKind;
  sourceType: GuideSourceType;
  sourcePath: string | null;
  loading: GuideLoading;
  matchers: GuideMatchers;
  isPublic: boolean;
  audience?: GuideAudience;
  isActive: boolean;
  bindings: Array<{ agentId: string; mode?: 'available' | 'required'; alwaysLoadForAgent?: boolean }>;
};

@Entity()
@Index(['guideId', 'version'], { unique: true })
export class GuideRevisionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid' }) projectId!: string;
  @Column({ type: 'uuid' }) guideId!: string;
  @Column({ type: 'int' }) version!: number;
  @Column({ type: 'varchar' }) contentHash!: string;
  @Column({ type: 'simple-json', nullable: true }) snapshot!: GuideRevisionSnapshot | null;
  @CreateDateColumn() createdAt!: Date;
}
