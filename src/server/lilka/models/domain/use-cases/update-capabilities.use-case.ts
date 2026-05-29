import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type ModelCapabilityData, ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class UpdateCapabilitiesUseCase {
  constructor(
    @InjectPinoLogger(UpdateCapabilitiesUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(id: string, data: ModelCapabilityData): Promise<void> {
    this.logger.info(`Updating capabilities for model ${id}`);

    await this.modelsRepository.updateCapabilities(id, data);

    this.logger.info(`Capabilities for model ${id} updated`);
  }
}
