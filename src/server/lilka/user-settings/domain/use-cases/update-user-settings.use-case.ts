import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { UUID } from '@/server/shared/types/uuid';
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
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async execute(data: UserSettingsUpdateData): Promise<UserSettingsEntity | null> {
    const { id, ...payload } = data;
    if (['transcriptionModelId', 'transcriptionCredentialId'].some((key) => key in payload) && this.dataSource) {
      const current = await this.getUserSettingsByIdUseCase.execute(id);
      const selection = { ...current, ...payload };
      if (selection.transcriptionModelId) {
        const model = await this.dataSource.getRepository(ModelEntity).findOne({
          where: { id: selection.transcriptionModelId as UUID },
          relations: { provider: true },
        });
        if (!model || !model.provider) {
          throw new BadRequestException('O modelo de transcrição selecionado não existe mais no catálogo.');
        }
        if (model.interactionKind !== 'transcription') {
          throw new BadRequestException('Selecione um modelo da categoria Transcrição (Console › Models).');
        }
        if (model.provider.name !== ProviderName.WHISPER_LOCAL) {
          if (model.provider.configurationRequired) {
            throw new BadRequestException('O provider do modelo de transcrição selecionado precisa ser configurado em Console › Providers.');
          }
          if (
            selection.transcriptionCredentialId &&
            !model.provider.credentials?.some((entry) => entry.id === selection.transcriptionCredentialId && entry.apiKey)
          ) {
            throw new BadRequestException('A credencial de transcrição selecionada não existe neste provider.');
          }
          if (
            !selection.transcriptionCredentialId &&
            model.provider.credentials?.length &&
            !model.provider.apiKey &&
            !model.provider.authFields?.some((field) => field.value)
          ) {
            throw new BadRequestException('Selecione uma credencial explícita para este provider.');
          }
        }
      }
    }
    this.logger.info(`Updating user settings: ${id}`);
    await this.userSettingsRepository.updateSettings(id, payload);
    const updated = await this.getUserSettingsByIdUseCase.execute(id);
    this.logger.info(`Completed updating user settings: ${id}`);
    return updated;
  }
}
