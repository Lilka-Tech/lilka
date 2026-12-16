import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import type { ProjectSubproject } from '@/server/shared/dotagents/dotagents-project-config.schema';
import { ProjectSyncStatus } from '@/server/shared/enums/project/project-sync-status.enum';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import type { ProjectSystemOneSettings } from '@/server/shared/hooks/project-system-one-settings.schema';
import type { ProjectGitOrigin } from '@/server/shared/schemas/project-snapshot.schema';

@Entity()
export class ProjectEntity {
  /** Transient warning returned after changing the effective Harness root. */
  orphanedHarnessPath?: string | null;

  /** Persisted gate: projection is enabled only after explicit adoption. */
  @Column({ default: 'not_checked' })
  harnessAdoptionStatus!: 'not_checked' | 'initializing' | 'absent' | 'invalid' | 'pending_review' | 'adopted' | 'declined';

  /** User-visible opt-in; independent from embedded/dedicated location. */
  @Column({ default: false })
  harnessSharingEnabled!: boolean;

  /** Transient summary produced only during project creation. */
  harnessDiscovery?: import('../services/project-harness-creation-detector.service').ProjectHarnessDiscovery | null;

  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 100 })
  name!: string;

  @Column({ nullable: true })
  emoji?: string | null;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ nullable: true })
  localFolderPath?: string | null;

  /**
   * Absolute path to a dedicated external Git repository that stores this
   * project's shared harness. When set, the harness lives at this path instead
   * of `<localFolderPath>/.agents`. The relationship is strictly 1:1 — a project
   * has at most one harness location, and a dedicated repository is used by at
   * most one project.
   */
  @Column({ nullable: true, unique: true })
  harnessRepositoryPath?: string | null;

  @Column({ nullable: true })
  linkedAgencyId?: string | null;

  @Column({ nullable: true })
  linkedAgentId?: string | null;

  @Column({ type: 'simple-json', nullable: true })
  linkedAgentIds?: string[] | null;

  @Column({ type: 'simple-json', nullable: true })
  linkedAgencyIds?: string[] | null;

  // --- Novos campos (projeto privado) ---

  @Column({ type: 'varchar', default: ProjectVisibility.PRIVATE })
  visibility!: ProjectVisibility;

  @Column({ nullable: true })
  ownerId?: string | null;

  @Column({ nullable: true, unique: true })
  inviteCode?: string | null;

  @Column({ nullable: true })
  remoteId?: string | null;

  @Column({ default: 0 })
  remoteVersion!: number;

  @Column({ type: 'datetime', nullable: true })
  lastSyncedAt?: Date | null;

  @Column({ type: 'varchar', default: ProjectSyncStatus.IDLE })
  lastSyncStatus!: ProjectSyncStatus;

  @Column({ type: 'text', nullable: true })
  lastSyncError?: string | null;

  @Column({ default: false })
  syncEnabled!: boolean;

  @Column({ default: false })
  pendingSyncPush!: boolean;

  @Column({ type: 'int', nullable: true })
  recordingsTtlDays?: number | null;

  /** Injeta memory.md do projeto no contexto das conversas. */
  @Column({ default: true })
  injectMemoryContext!: boolean;

  @Column({ type: 'simple-json', nullable: true })
  systemOneSettings?: ProjectSystemOneSettings | null;

  /** Registered subprojects stored exclusively in Lilka SQLite (never written to project .agents/config.yaml). */
  @Column({ type: 'simple-json', nullable: true })
  subprojects?: ProjectSubproject[] | null;

  /** Remotes Git atrelados ao projeto (auto-detectados ou manuais), sincronizados via snapshot. */
  @Column({ type: 'simple-json', nullable: true })
  gitOrigins?: ProjectGitOrigin[] | null;

  /** Checkout/worktrees currently displayed by Code and Changes. */
  @Column({ type: 'simple-json', nullable: true })
  workspaceSelection?: WorkspaceSelection | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
