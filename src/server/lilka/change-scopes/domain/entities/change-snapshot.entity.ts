import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { FileChangeEntry } from '@/server/lilka/conversation-changes/domain/types/file-change.types';

@Entity()
@Index(['scopeId', 'version'], { unique: true, where: 'repositoryScopeId IS NULL' })
@Index(['repositoryScopeId', 'version'], { unique: true, where: 'repositoryScopeId IS NOT NULL' })
export class ChangeSnapshotEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  scopeId!: string;

  @Column('text', { nullable: true })
  repositoryScopeId?: string | null;

  @Column('text', { nullable: true })
  repositoryId?: string | null;

  @Column('text', { nullable: true })
  repositoryRelativePath?: string | null;

  @Column('integer')
  version!: number;

  @Column('text')
  baseSha!: string;

  @Column('text', { nullable: true })
  headSha?: string | null;

  @Column('text')
  diffHash!: string;

  @Column('simple-json', { nullable: true })
  changes?: FileChangeEntry[] | null;

  @Column('simple-array', { nullable: true })
  changedFiles?: string[] | null;

  @Column('text', { nullable: true })
  executionId?: string | null;

  @Column('text', { nullable: true })
  attemptId?: string | null;

  @Column('text', { nullable: true })
  validationSummary?: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
