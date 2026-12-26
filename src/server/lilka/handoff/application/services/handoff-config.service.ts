import { Inject, Injectable, Optional } from '@nestjs/common';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { UpdateUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/update-user-settings.use-case';
import { type AmbientCaptureConfig, DEFAULT_AMBIENT_CAPTURE_CONFIG, normalizeAmbientCaptureConfig } from '@/shared/models/ambient-capture.schema';
import {
  DEFAULT_HANDOFF_CONFIG,
  type HandoffConfig,
  type HandoffConfigPatch,
  HandoffConfigSchema,
  normalizeHandoffConfig,
} from '@/shared/models/handoff.schema';

type AmbientConfigWithHandoff = AmbientCaptureConfig & { handoff?: HandoffConfig };

@Injectable()
export class HandoffConfigService {
  private fallbackConfig: HandoffConfig = DEFAULT_HANDOFF_CONFIG;

  constructor(
    @Optional() @Inject(GetOrCreateDefaultUserSettingsUseCase) private readonly getSettings?: GetOrCreateDefaultUserSettingsUseCase,
    @Optional() @Inject(UpdateUserSettingsUseCase) private readonly updateSettings?: UpdateUserSettingsUseCase,
  ) {}

  async getUserSettings(): Promise<UserSettingsEntity | null> {
    if (!this.getSettings) return null;
    try {
      return await this.getSettings.execute();
    } catch {
      return null;
    }
  }

  async getConfig(): Promise<HandoffConfig> {
    const settings = await this.getUserSettings();
    if (!settings) return this.fallbackConfig;
    const ambient = settings.ambientCaptureConfig as Partial<AmbientConfigWithHandoff> | null | undefined;
    return normalizeHandoffConfig(ambient?.handoff);
  }

  async updateConfig(patch: Partial<HandoffConfigPatch>): Promise<HandoffConfig> {
    const current = await this.getConfig();
    const merged = HandoffConfigSchema.parse({
      ...current,
      ...patch,
      slots: {
        ...current.slots,
        ...(patch.slots ?? {}),
      },
    });

    const settings = await this.getUserSettings();
    if (!settings || !this.updateSettings) {
      this.fallbackConfig = merged;
      return merged;
    }

    const existingAmbient = (settings.ambientCaptureConfig ?? {}) as Record<string, unknown>;
    const updatedAmbient = {
      ...existingAmbient,
      handoff: merged,
    } as unknown as AmbientCaptureConfig;

    await this.updateSettings.execute({
      id: settings.id,
      ambientCaptureConfig: updatedAmbient,
    });
    this.fallbackConfig = merged;
    return merged;
  }

  async getAmbientConfig(): Promise<AmbientCaptureConfig> {
    const settings = await this.getUserSettings();
    return settings ? normalizeAmbientCaptureConfig(settings.ambientCaptureConfig) : DEFAULT_AMBIENT_CAPTURE_CONFIG;
  }

  async getTranscriptionLanguage(): Promise<string | null> {
    const settings = await this.getUserSettings();
    return settings?.transcriptionLanguage?.trim() || null;
  }
}
