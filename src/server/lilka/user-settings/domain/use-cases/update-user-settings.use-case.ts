import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import type { UUID } from '@/server/shared/types/uuid';
import {
  CAPABILITY_MODEL_SLOTS,
  type CapabilityModelBinding,
  type CapabilityModelSlot,
  type DefaultCapabilityModelsMap,
  SLOT_REQUIRED_CAPABILITY,
} from '@/shared/models/capability-defaults.schema';
import { modelHasCapability } from '@/shared/models/model-capabilities';
import type { UserSettingsEntity } from '../entities/user-settings.entity';
import { UserSettingsRepository, type UserSettingsUpdateData, type UserSettingsUpdatePayload } from '../repositories/user-settings.repository';
import { GetUserSettingsByIdUseCase } from './get-user-settings-by-id.use-case';

const SLOT_LABELS: Record<CapabilityModelSlot, string> = {
  decisions: 'Decisions',
  embeddings: 'Embeddings',
  transcription: 'Transcrição',
  transcriptCleanup: 'Limpeza de Transcrição',
  imageGeneration: 'Geração de Imagem',
  imageInput: 'Entrada de Imagem (Visão)',
  audioGeneration: 'Geração de Áudio (TTS)',
  audioInput: 'Entrada de Áudio',
  videoGeneration: 'Geração de Vídeo',
  videoInput: 'Entrada de Vídeo',
  live: 'Live (any-to-any)',
};

const CAPABILITY_SYNC_KEYS = [
  'defaultCapabilityModels',
  'transcriptionModelId',
  'transcriptionCredentialId',
  'embeddingModelId',
  'embeddingCredentialId',
] as const;

function mirrorDefaultsToLegacy(payload: UserSettingsUpdatePayload): void {
  const defaults = payload.defaultCapabilityModels;
  if (!defaults) return;
  if ('transcription' in defaults && !('transcriptionModelId' in payload)) {
    payload.transcriptionModelId = defaults.transcription?.modelId ?? null;
    payload.transcriptionCredentialId = defaults.transcription?.credentialId ?? null;
  }
  if ('embeddings' in defaults && !('embeddingModelId' in payload)) {
    payload.embeddingModelId = defaults.embeddings?.modelId ?? null;
    payload.embeddingCredentialId = defaults.embeddings?.credentialId ?? null;
  }
}

function syncLegacyCapabilityColumns(payload: UserSettingsUpdatePayload, current: UserSettingsEntity | null): DefaultCapabilityModelsMap {
  const mergedDefaults: DefaultCapabilityModelsMap = {
    ...(current?.defaultCapabilityModels ?? {}),
    ...(payload.defaultCapabilityModels ?? {}),
  };

  if ('defaultCapabilityModels' in payload) mirrorDefaultsToLegacy(payload);

  if ('transcriptionModelId' in payload || 'transcriptionCredentialId' in payload) {
    const nextModelId = payload.transcriptionModelId !== undefined ? payload.transcriptionModelId : (current?.transcriptionModelId ?? null);
    const nextCredId = payload.transcriptionCredentialId !== undefined ? payload.transcriptionCredentialId : (current?.transcriptionCredentialId ?? null);
    mergedDefaults.transcription = nextModelId ? { modelId: nextModelId, credentialId: nextCredId } : null;
    payload.defaultCapabilityModels = mergedDefaults;
  }

  if ('embeddingModelId' in payload || 'embeddingCredentialId' in payload) {
    const nextModelId = payload.embeddingModelId !== undefined ? payload.embeddingModelId : (current?.embeddingModelId ?? null);
    const nextCredId = payload.embeddingCredentialId !== undefined ? payload.embeddingCredentialId : (current?.embeddingCredentialId ?? null);
    mergedDefaults.embeddings = nextModelId ? { modelId: nextModelId, credentialId: nextCredId } : null;
    payload.defaultCapabilityModels = mergedDefaults;
  }

  if (payload.defaultCapabilityModels === null) {
    payload.defaultCapabilityModels = {};
  } else if ('defaultCapabilityModels' in payload) {
    payload.defaultCapabilityModels = mergedDefaults;
  }
  return mergedDefaults;
}

function assertProviderCredentialValid(provider: ModelEntity['provider'], label: string, credentialId?: string | null): void {
  if (provider.name === ProviderName.WHISPER_LOCAL || provider.name === ProviderName.LOCAL_ONNX || provider.name === 'openai-account') return;
  if (provider.configurationRequired) {
    throw new BadRequestException(`O provider do modelo de ${label} selecionado precisa ser configurado em Console › Providers.`);
  }
  if (credentialId && !provider.credentials?.some((entry) => entry.id === credentialId && entry.apiKey)) {
    throw new BadRequestException(`A credencial selecionada para ${label} não existe neste provider.`);
  }
  if (!credentialId && provider.credentials?.length && !provider.apiKey && !provider.authFields?.some((field) => field.value)) {
    throw new BadRequestException('Selecione uma credencial explícita para este provider.');
  }
}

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
    const { id, ...incoming } = data;
    const payload: UserSettingsUpdatePayload = { ...incoming };

    if (CAPABILITY_SYNC_KEYS.some((key) => key in payload)) {
      const current = await this.getUserSettingsByIdUseCase.execute(id);
      const mergedDefaults = syncLegacyCapabilityColumns(payload, current);
      if (this.dataSource) {
        for (const slot of this.resolveChangedSlots(incoming)) {
          const binding = mergedDefaults[slot];
          if (binding?.modelId) await this.validateCapabilityBinding(slot, binding);
        }
      }
    }

    this.logger.info(`Updating user settings: ${id}`);
    await this.userSettingsRepository.updateSettings(id, payload);
    const updated = await this.getUserSettingsByIdUseCase.execute(id);
    this.logger.info(`Completed updating user settings: ${id}`);
    return updated;
  }

  private resolveChangedSlots(incoming: UserSettingsUpdatePayload): CapabilityModelSlot[] {
    const slots = new Set<CapabilityModelSlot>();
    if ('transcriptionModelId' in incoming || 'transcriptionCredentialId' in incoming) slots.add('transcription');
    if ('embeddingModelId' in incoming || 'embeddingCredentialId' in incoming) slots.add('embeddings');
    if (incoming.defaultCapabilityModels) {
      for (const slot of CAPABILITY_MODEL_SLOTS) {
        if (slot in incoming.defaultCapabilityModels) slots.add(slot);
      }
    }
    return [...slots];
  }

  private async validateCapabilityBinding(slot: CapabilityModelSlot, binding: CapabilityModelBinding): Promise<void> {
    if (!this.dataSource) return;
    const label = SLOT_LABELS[slot];
    const model = await this.dataSource.getRepository(ModelEntity).findOne({
      where: { id: binding.modelId as UUID },
      relations: { provider: true },
    });
    if (!model || !model.provider) {
      throw new BadRequestException(`O modelo de ${label} selecionado não existe mais no catálogo.`);
    }
    if (!modelHasCapability(model, SLOT_REQUIRED_CAPABILITY[slot])) {
      throw new BadRequestException(`Selecione um modelo da categoria ${label} (Console › Models).`);
    }
    assertProviderCredentialValid(model.provider, label, binding.credentialId);
  }
}
