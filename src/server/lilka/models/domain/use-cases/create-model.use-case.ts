import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { inferInteractionKindFromModalities, modelSupportsTextChat, normalizeModalityList } from '@/shared/models/model-capabilities';
import { hfPipelineTagToProfile } from '@/shared/models/model-pipeline-tasks';
import type { ModelEntity } from '../entities/model.entity';
import { type ModelCreatePayload, ModelsRepository } from '../repositories/models.repository';
import { classifyModelProfile } from '../services/model-kind-classifier';

function resolveInitialModalities(
  initialData: ModelCreatePayload,
  inferred: { interactionKind: ModelCreatePayload['interactionKind']; inputModalities: string[]; outputModalities: string[] },
  hasExplicit: boolean,
) {
  const inputModalities = initialData.inputModalities !== undefined ? normalizeModalityList(initialData.inputModalities) : inferred.inputModalities;
  const outputModalities = initialData.outputModalities !== undefined ? normalizeModalityList(initialData.outputModalities) : inferred.outputModalities;
  const fallbackKind = inferred.interactionKind ?? 'generative';
  const interactionKind =
    initialData.interactionKind ?? (hasExplicit ? inferInteractionKindFromModalities(inputModalities, outputModalities, fallbackKind) : fallbackKind);
  return { inputModalities, outputModalities, interactionKind };
}

function resolvePipelineTag(initialTag: string | null | undefined, inferredTag?: string): string | null {
  if (inferredTag) return inferredTag;
  return initialTag ?? null;
}

function resolveCreatePayload(initialData: ModelCreatePayload, trimmedName: string): ModelCreatePayload {
  const tagProfile = initialData.pipelineTag ? hfPipelineTagToProfile(initialData.pipelineTag) : null;
  const inferred = tagProfile ?? classifyModelProfile(trimmedName);
  const hasExplicit = Boolean(initialData.inputModalities || initialData.outputModalities || tagProfile);
  const { inputModalities, outputModalities, interactionKind } = resolveInitialModalities(initialData, inferred, hasExplicit);
  const supportsText = modelSupportsTextChat({ interactionKind, inputModalities, outputModalities });
  return {
    ...initialData,
    name: trimmedName,
    interactionKind,
    inputModalities,
    outputModalities,
    pipelineTag: resolvePipelineTag(initialData.pipelineTag, inferred.pipelineTag),
    capabilitiesManualOverride: initialData.capabilitiesManualOverride ?? hasExplicit,
    supportsTools: initialData.supportsTools ?? supportsText,
    supportsStreaming: initialData.supportsStreaming ?? supportsText,
  };
}

@Injectable()
export class CreateModelUseCase {
  constructor(
    @InjectPinoLogger(CreateModelUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(initialData: ModelCreatePayload): Promise<ModelEntity> {
    if (!initialData.name?.trim()) throw new BadRequestException('O nome do modelo não pode ficar vazio.');
    const data = resolveCreatePayload(initialData, initialData.name.trim());

    this.logger.info(`Creating model with name ${data.name}`);

    const model = await this.modelsRepository.create(data);

    this.logger.info(`Model ${model.id} created`);

    return model;
  }
}
