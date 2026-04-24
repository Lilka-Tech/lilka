import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { ModelCapabilityData } from '../dtos/model.dto';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class UpdateCapabilitiesUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string, data: ModelCapabilityData): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      await this.modelsRepository.updateCapabilities(id, data);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
