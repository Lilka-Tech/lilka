import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelsRepository } from '../repositories/models.repository';
import type { ModelCapabilityUpdate } from '../types/model.type';

@Injectable()
export class BulkUpdateCapabilitiesUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(updates: ModelCapabilityUpdate[]): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ count: updates.length })}`);
    try {
      await Promise.all(
        updates.map((update) =>
          this.modelsRepository.updateCapabilities(update.id, {
            openRouterId: update.openRouterId,
            inputModalities: update.inputModalities,
            outputModalities: update.outputModalities,
          }),
        ),
      );
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
