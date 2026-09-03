import { Injectable, type OnModuleInit } from '@nestjs/common';
import { ContextWindowCapMigrationSeed } from './context-window-cap-migration.seed';
import { UserSettingsRecoveryMigrationSeed } from './user-settings-recovery-migration.seed';
import { TranscriptionSettingsMigrationSeed } from './transcription-settings-migration.seed';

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
  ) {}

  async onModuleInit(): Promise<void> {
    await this.recoveryMigration.run();
    await this.contextWindowMigration.run();
    await this.transcriptionSettingsMigration.run();
  }
}
