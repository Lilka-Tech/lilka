import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { FileTypeCategory, FileViewPreset } from '@/shared/helpers/file-type-classifier.helper';

@Entity()
export class UserSettingsEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** Authenticated Lilka account currently owning private desktop state. */
  @Column({ type: 'varchar', nullable: true })
  activeAccountId?: string | null;

  /** Display name of the authenticated account, cached locally for authorship without a round-trip. */
  @Column({ type: 'varchar', nullable: true })
  activeAccountName?: string | null;

  /** User-editable local username used as message/task authorship when signed out. No avatar/photo. */
  @Column({ type: 'varchar', nullable: true })
  localDisplayName?: string | null;

  /** Lilka interface language selected for this local user profile. */
  @Column({ type: 'varchar', default: 'en' })
  interfaceLanguage!: string;

  @Column({ type: 'float', default: 0.7 })
  defaultTemperature!: number;

  @Column({ type: 'float', nullable: true })
  defaultTopP?: number;

  @Column({ type: 'float', nullable: true })
  defaultPresencePenalty?: number;

  @Column({ type: 'float', nullable: true })
  defaultFrequencyPenalty?: number;

  @Column({ default: 120000 })
  defaultTimeout!: number;

  @Column({ type: 'datetime', nullable: true })
  lastModelsSyncAt?: Date | null;

  @Column({ type: 'int', nullable: true })
  lastModelsSyncedCount?: number | null;

  @Column({ type: 'int', nullable: true })
  lastModelsSyncFailedCount?: number | null;

  @Column({ type: 'boolean', default: true })
  chatTitleEnabled!: boolean;

  @Column({ type: 'int', default: 1 })
  chatTitleTriggerMessage!: number;

  @Column({ type: 'int', nullable: true })
  chatTitleRegenerateEvery?: number | null;

  @Column({ type: 'boolean', default: true })
  taskTitleEnabled!: boolean;

  @Column({ type: 'int', default: 1 })
  taskTitleTriggerMessage!: number;

  @Column({ type: 'int', nullable: true })
  taskTitleRegenerateEvery?: number | null;

  @Column({ type: 'boolean', default: true })
  resumeInterruptedTasks!: boolean;

  /** Optional user-owned ceiling applied to every model/ACP context window. */
  @Column({ type: 'int', nullable: true })
  contextWindowCapTokens?: number | null;

  @Column({ type: 'varchar', default: 'whisper-local' })
  transcriptionBackend!: 'whisper-local' | 'openai-compatible';

  @Column({ type: 'varchar', nullable: true })
  transcriptionProviderId?: string | null;

  @Column({ type: 'varchar', nullable: true })
  transcriptionModel?: string | null;

  @Column({ type: 'varchar', nullable: true })
  transcriptionCredentialId?: string | null;

  /** Local Whisper model used when a transcription call does not override it. */
  @Column({ type: 'varchar', default: 'base' })
  transcriptionWhisperModel!: string;

  /** Optional Whisper language hint. Null keeps automatic language detection. */
  @Column({ type: 'varchar', nullable: true })
  transcriptionLanguage?: string | null;

  /** Active file-tree view preset. Drives the type filter applied client-side (AD-009/AD-010). */
  @Column({ type: 'varchar', default: 'finder' })
  fileViewPreset!: FileViewPreset;

  /** Explicit file-type categories the tree shows. Null lets the active preset decide. */
  @Column({ type: 'simple-json', nullable: true })
  fileViewTypes?: FileTypeCategory[] | null;

  /** Whether the first-run view-preference onboarding prompt has already run (ONB-01). Seeds view preset only; never a role (AD-006). */
  @Column({ type: 'boolean', default: false })
  onboardingCompleted!: boolean;
}
