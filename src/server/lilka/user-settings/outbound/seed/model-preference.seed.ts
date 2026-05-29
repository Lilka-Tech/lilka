import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelPurpose } from '../../../../shared/enums/ai/model-purpose.enum';
import { ToolExecutionMode } from '../../../../shared/enums/tools/tool-execution-mode.enum';
import { ModelPreferenceEntity } from '../../domain/entities/model-preference.entity';
import { UserSettingsRepository } from '../../domain/repositories/user-settings.repository';

@Injectable()
export class ModelPreferenceSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(ModelPreferenceSeed.name)
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
  ) {}

  async onApplicationBootstrap() {
    await this.seed();
  }

  async seed(): Promise<void> {
    this.logger.info('Seeding default model preferences');

    const settings = await this.ensureSetting();

    const defaultPurposes = Object.values(ModelPurpose);

    const existingPreferences = settings.modelPreferences || [];
    const existingPurposes = existingPreferences.map((p) => p.purpose);

    const missingPurposes = defaultPurposes.filter((p) => !existingPurposes.includes(p));

    if (missingPurposes.length > 0) {
      this.logger.info(`Adding ${missingPurposes.length} missing model preferences to UserSettings ID: ${settings.id}`);

      const preferencesToCreate = missingPurposes.map((purpose) =>
        this.userSettingsRepository.createPreferenceDraft({
          purpose,
          settingsId: settings.id,
        }),
      );

      await this.userSettingsRepository.savePreferences(preferencesToCreate);
    } else {
      this.logger.info(`UserSettings ID: ${settings.id} already has all model preferences.`);
    }

    this.logger.info('Successfully seeded model preferences.');
  }

  private async ensureSetting() {
    const settingsList = await this.userSettingsRepository.findAllWithPreferences();

    if (settingsList.length > 0) {
      return settingsList[0];
    }

    this.logger.info('No UserSettings found. Creating a default one for seeding model preferences.');

    const newSettings = this.userSettingsRepository.createSettingsDraft({
      toolExecutionMode: ToolExecutionMode.AUTO,
      enableStreaming: true,
    });

    const savedSettings = await this.userSettingsRepository.saveSettings(newSettings);
    return Object.assign(savedSettings, { modelPreferences: [] as ModelPreferenceEntity[] });
  }
}
