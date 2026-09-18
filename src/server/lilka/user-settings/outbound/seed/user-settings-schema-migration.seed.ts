import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AuthorIdentityMigrationSeed } from './author-identity-migration.seed';
import { ContextWindowCapMigrationSeed } from './context-window-cap-migration.seed';
import { FileViewPreferenceMigrationSeed } from './file-view-preference-migration.seed';
import { InterfaceLanguageMigrationSeed } from './interface-language-migration.seed';
import { OnboardingCompletionMigrationSeed } from './onboarding-completion-migration.seed';
import { TranscriptionSettingsMigrationSeed } from './transcription-settings-migration.seed';
import { UserSettingsRecoveryMigrationSeed } from './user-settings-recovery-migration.seed';

/**
 * Nest initializes providers in parallel. Keep SQLite schema migrations behind a
 * single lifecycle hook so their transactions cannot overlap on one connection.
 */
@Injectable()
export class UserSettingsSchemaMigrationSeed implements OnModuleInit {
  constructor(
    private readonly recoveryMigration: UserSettingsRecoveryMigrationSeed,
    private readonly contextWindowMigration: ContextWindowCapMigrationSeed,
    private readonly transcriptionSettingsMigration: TranscriptionSettingsMigrationSeed,
    private readonly authorIdentityMigration: AuthorIdentityMigrationSeed,
    private readonly interfaceLanguageMigration: InterfaceLanguageMigrationSeed,
    private readonly fileViewPreferenceMigration: FileViewPreferenceMigrationSeed,
    private readonly onboardingCompletionMigration: OnboardingCompletionMigrationSeed,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.recoveryMigration.run();
    await this.contextWindowMigration.run();
    await this.transcriptionSettingsMigration.run();
    await this.authorIdentityMigration.run();
    await this.interfaceLanguageMigration.run();
    await this.fileViewPreferenceMigration.run();
    await this.onboardingCompletionMigration.run();
  }
}
