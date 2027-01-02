import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type ModelCapabilityData, ModelsRepository } from '../repositories/models.repository';

export type ModelCapabilityUpdate = ModelCapabilityData & { id: string };

@Injectable()
export class BulkUpdateCapabilitiesUseCase {
  constructor(
    @InjectPinoLogger(BulkUpdateCapabilitiesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(updates: ModelCapabilityUpdate[]): Promise<void> {
    this.logger.info(`Bulk updating capabilities for ${updates.length} models`);

    await Promise.all(
      updates.map((update) =>
        this.modelsRepository.updateCapabilities(update.id, {
          openRouterId: update.openRouterId,
          inputModalities: update.inputModalities,
          outputModalities: update.outputModalities,
          ...(update.pipelineTag !== undefined ? { pipelineTag: update.pipelineTag } : {}),
          pricePerMTokensIn: update.pricePerMTokensIn,
          pricePerMTokensOut: update.pricePerMTokensOut,
          pricePerMTokensCachedIn: update.pricePerMTokensCachedIn,
          interactionKind: update.interactionKind,
          supportsTools: update.supportsTools,
          supportsStreaming: update.supportsStreaming,
        }),
      ),
    );

    this.logger.info(`Bulk capabilities update completed for ${updates.length} models`);
  }
}
