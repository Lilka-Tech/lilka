import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { inferInteractionKindFromModalities, modelSupportsTextChat, normalizeModalityList } from '@/shared/models/model-capabilities';
import type { ModelEntity } from '../entities/model.entity';
import { type ModelCreatePayload, ModelsRepository } from '../repositories/models.repository';
import { classifyModelProfile } from '../services/model-kind-classifier';

@Injectable()
export class CreateModelUseCase {
  constructor(
    @InjectPinoLogger(CreateModelUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(initialData: ModelCreatePayload): Promise<ModelEntity> {
    let data: ModelCreatePayload = initialData;

    if (!data.name?.trim()) throw new BadRequestException('O nome do modelo não pode ficar vazio.');
    const trimmedName = data.name.trim();
    const inferred = classifyModelProfile(trimmedName);
    const hasExplicitModalities = data.inputModalities !== undefined || data.outputModalities !== undefined;
    const inputModalities = data.inputModalities !== undefined ? normalizeModalityList(data.inputModalities) : inferred.inputModalities;
    const outputModalities = data.outputModalities !== undefined ? normalizeModalityList(data.outputModalities) : inferred.outputModalities;
    const interactionKind =
      data.interactionKind ??
      (hasExplicitModalities ? inferInteractionKindFromModalities(inputModalities, outputModalities, inferred.interactionKind) : inferred.interactionKind);
    const supportsText = modelSupportsTextChat({ interactionKind, inputModalities, outputModalities });
    data = {
      ...data,
      name: trimmedName,
      interactionKind,
      inputModalities,
      outputModalities,
      capabilitiesManualOverride: data.capabilitiesManualOverride ?? hasExplicitModalities,
      supportsTools: data.supportsTools ?? supportsText,
      supportsStreaming: data.supportsStreaming ?? supportsText,
    };

    this.logger.info(`Creating model with name ${data.name}`);

    const model = await this.modelsRepository.create(data);

    this.logger.info(`Model ${model.id} created`);

    return model;
  }
}
