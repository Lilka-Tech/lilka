import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ModelEntity } from '../entities/model.entity';
import { type ModelCreatePayload, ModelsRepository } from '../repositories/models.repository';
import { classifyModelInteractionKind } from '../services/model-kind-classifier';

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
    const interactionKind = data.interactionKind ?? classifyModelInteractionKind(trimmedName);
    const isGenerative = interactionKind === 'generative';
    data = {
      ...data,
      name: trimmedName,
      interactionKind,
      supportsTools: data.supportsTools ?? isGenerative,
      supportsStreaming: data.supportsStreaming ?? isGenerative,
    };

    this.logger.info(`Creating model with name ${data.name}`);

    const model = await this.modelsRepository.create(data);

    this.logger.info(`Model ${model.id} created`);

    return model;
  }
}
