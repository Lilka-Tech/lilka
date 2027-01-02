import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { inferInteractionKindFromModalities, modelSupportsTextChat, normalizeModalityList } from '@/shared/models/model-capabilities';
import { hfPipelineTagToProfile } from '@/shared/models/model-pipeline-tasks';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository, type ModelUpdatePayload } from '../repositories/models.repository';
import { classifyModelProfile } from '../services/model-kind-classifier';

@Injectable()
export class UpdateModelUseCase {
  constructor(
    @InjectPinoLogger(UpdateModelUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(id: string, initialData: ModelUpdatePayload): Promise<ModelEntity | null> {
    let data: ModelUpdatePayload = { ...initialData };

    if (data.name !== undefined) {
      if (!data.name.trim()) throw new BadRequestException('O nome do modelo não pode ficar vazio.');
      data = { ...data, name: data.name.trim() };
    }

    const resettingAutoDetection =
      data.capabilitiesManualOverride === false && data.inputModalities === undefined && data.outputModalities === undefined && data.pipelineTag === undefined;
    if (resettingAutoDetection) {
      const existing = await this.modelsRepository.findById(id);
      if (existing) {
        const inferred = classifyModelProfile(data.name ?? existing.name, existing.provider?.name, existing.openRouterId);
        data = {
          ...data,
          interactionKind: inferred.interactionKind,
          inputModalities: inferred.inputModalities,
          outputModalities: inferred.outputModalities,
          pipelineTag: inferred.pipelineTag ?? null,
          supportsTools: inferred.supportsTools,
          supportsStreaming: inferred.supportsStreaming,
          capabilitiesManualOverride: false,
        };
      }
    } else if (
      data.inputModalities !== undefined ||
      data.outputModalities !== undefined ||
      data.interactionKind !== undefined ||
      data.pipelineTag !== undefined
    ) {
      const existing = await this.modelsRepository.findById(id);
      const tagProfile = data.pipelineTag ? hfPipelineTagToProfile(data.pipelineTag) : null;
      const inputModalities =
        data.inputModalities !== undefined
          ? normalizeModalityList(data.inputModalities)
          : tagProfile
            ? tagProfile.inputModalities
            : normalizeModalityList(existing?.inputModalities);
      const outputModalities =
        data.outputModalities !== undefined
          ? normalizeModalityList(data.outputModalities)
          : tagProfile
            ? tagProfile.outputModalities
            : normalizeModalityList(existing?.outputModalities);
      const interactionKind =
        data.interactionKind ??
        tagProfile?.interactionKind ??
        inferInteractionKindFromModalities(inputModalities, outputModalities, existing?.interactionKind ?? 'generative');
      const supportsText = modelSupportsTextChat({ interactionKind, inputModalities, outputModalities });
      data = {
        ...data,
        ...(data.inputModalities !== undefined || tagProfile ? { inputModalities } : {}),
        ...(data.outputModalities !== undefined || tagProfile ? { outputModalities } : {}),
        ...(data.pipelineTag !== undefined ? { pipelineTag: tagProfile?.pipelineTag ?? data.pipelineTag } : {}),
        interactionKind,
        capabilitiesManualOverride: data.capabilitiesManualOverride ?? true,
        supportsTools: data.supportsTools ?? (supportsText ? (existing?.supportsTools ?? true) : false),
        supportsStreaming: data.supportsStreaming ?? (supportsText ? (existing?.supportsStreaming ?? true) : false),
      };
    }

    this.logger.info(`Updating model with id ${id}`);

    await this.modelsRepository.update(id, data);
    const model = await this.modelsRepository.findById(id);

    this.logger.info(`Model with id ${id} updated`);

    return model;
  }
}
