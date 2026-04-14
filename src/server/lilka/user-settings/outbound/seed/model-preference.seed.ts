import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ModelPreferenceEntity } from '../../domain/entities/model-preference.entity';
import { UserSettingsEntity } from '../../domain/entities/user-settings.entity';
import { ModelPurpose } from '../../domain/types/model-purpose.enum';

@Injectable()
export class ModelPreferenceSeed implements OnApplicationBootstrap {
  constructor(
    private readonly logger: PinoLogger,
    @InjectRepository(UserSettingsEntity)
    private readonly settingsRepository: Repository<UserSettingsEntity>,
    @InjectRepository(ModelPreferenceEntity)
    private readonly preferenceRepository: Repository<ModelPreferenceEntity>,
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
      this.logger.info(
        `Adding ${missingPurposes.length} missing model preferences to UserSettings ID: ${settings.id}`,
      );

      const preferencesToCreate = missingPurposes.map((purpose) => {
        return this.preferenceRepository.create({
          purpose,
          userSettings: { id: settings.id },
          model: null,
        });
      });

      await this.preferenceRepository.save(preferencesToCreate);
    } else {
      this.logger.info(`UserSettings ID: ${settings.id} already has all model preferences.`);
    }

    this.logger.info('Successfully seeded model preferences.');
  }

  private async ensureSetting(): Promise<UserSettingsEntity> {
    let settingsList = await this.settingsRepository.find({ relations: ['modelPreferences'] });

    if (settingsList.length === 0) {
      this.logger.info(
        'No UserSettings found. Creating a default one for seeding model preferences.',
      );

      const newSettings = this.settingsRepository.create({
        toolExecutionMode: 'auto',
        enableStreaming: true,
      });

      const savedSettings = await this.settingsRepository.save(newSettings);
      settingsList = [savedSettings];
    }

    return settingsList[0];
  }
}
