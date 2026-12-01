import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository, type UserSettingsUpdateData } from '../repositories/user-settings.repository';
import { GetUserSettingsByIdUseCase } from './get-user-settings-by-id.use-case';

@Injectable()
export class UpdateUserSettingsUseCase {
  constructor(
    @InjectPinoLogger(UpdateUserSettingsUseCase.name)
    private readonly logger: PinoLogger,
    private readonly userSettingsRepository: UserSettingsRepository,
    private readonly getUserSettingsByIdUseCase: GetUserSettingsByIdUseCase,
    @Optional() @InjectRepository(ProviderEntity) private readonly providers?: Repository<ProviderEntity>,
  ) {}

  async execute(data: UserSettingsUpdateData): Promise<UserSettingsEntity | null> {
    const { id, ...payload } = data;
    if (['transcriptionBackend', 'transcriptionProviderId', 'transcriptionModel', 'transcriptionCredentialId'].some((key) => key in payload)) {
      const current = await this.getUserSettingsByIdUseCase.execute(id);
      const selection = { ...current, ...payload };
      if (selection.transcriptionBackend === 'openai-compatible') {
        if (!selection.transcriptionProviderId || !selection.transcriptionModel?.trim())
          throw new BadRequestException('Choose a transcription provider and model.');
        const provider = await this.providers?.findOneBy({ id: selection.transcriptionProviderId });
        if (!provider || provider.configurationRequired)
          throw new BadRequestException('The selected transcription provider is unavailable or requires configuration.');
        if (selection.transcriptionCredentialId && !provider.credentials?.some((entry) => entry.id === selection.transcriptionCredentialId && entry.apiKey))
          throw new BadRequestException('The selected transcription credential does not exist.');
        if (!selection.transcriptionCredentialId && provider.credentials?.length && !provider.apiKey && !provider.authFields?.some((field) => field.value))
          throw new BadRequestException('Select an explicit transcription credential.');
      }
    }
    this.logger.info(`Updating user settings: ${id}`);
    await this.userSettingsRepository.updateSettings(id, payload);
    const updated = await this.getUserSettingsByIdUseCase.execute(id);
    this.logger.info(`Completed updating user settings: ${id}`);
    return updated;
  }
}
