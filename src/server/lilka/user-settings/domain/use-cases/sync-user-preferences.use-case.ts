import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { UserSyncContract } from '../contracts/user-sync.contract';
import { UserSettingsRepository } from '../repositories/user-settings.repository';

@Injectable()
export class SyncUserPreferencesUseCase {
  private dirty = false;
  private syncInterval: ReturnType<typeof setInterval> | null = null;

  constructor(
    @InjectPinoLogger(SyncUserPreferencesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: UserSettingsRepository,
    private readonly userSync: UserSyncContract,
  ) {
    this.startPeriodicSync();
  }

  markDirty(): void {
    this.dirty = true;
  }

  async execute(): Promise<void> {
    if (this.dirty) {
      await this.push();
      this.dirty = false;
    } else {
      await this.pull();
    }
  }

  private async push(): Promise<void> {
    try {
      const settings = await this.repository.findFirstWithPreferences();
      if (!settings) return;
      this.logger.info('Pushing preferences to API');
      await this.userSync.pushPreferences({
        toolExecutionMode: settings.toolExecutionMode,
        enableStreaming: settings.enableStreaming,
        defaultTemperature: settings.defaultTemperature,
        defaultMaxTokens: settings.defaultMaxTokens ?? null,
        defaultTopP: settings.defaultTopP ?? null,
        defaultPresencePenalty: settings.defaultPresencePenalty ?? null,
        defaultFrequencyPenalty: settings.defaultFrequencyPenalty ?? null,
        defaultTimeout: settings.defaultTimeout,
        preferences: null,
      });
    } catch (err) {
      this.logger.warn(`Push failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private async pull(): Promise<void> {
    try {
      const remote = await this.userSync.pullPreferences();
      if (!remote) return;
      const settings = await this.repository.findFirstWithPreferences();
      if (!settings) return;
      this.logger.info('Pulling preferences from API');
      await this.repository.updateSettings(settings.id, {
        toolExecutionMode: remote.toolExecutionMode as any,
        enableStreaming: remote.enableStreaming,
        defaultTemperature: remote.defaultTemperature,
        defaultMaxTokens: remote.defaultMaxTokens ?? undefined,
        defaultTopP: remote.defaultTopP ?? undefined,
        defaultPresencePenalty: remote.defaultPresencePenalty ?? undefined,
        defaultFrequencyPenalty: remote.defaultFrequencyPenalty ?? undefined,
        defaultTimeout: remote.defaultTimeout,
      });
    } catch (err) {
      this.logger.warn(`Pull failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private startPeriodicSync(): void {
    this.syncInterval = setInterval(() => this.execute().catch(() => {}), 60_000);
  }
}
