import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository, type ModelUpdatePayload } from '../repositories/models.repository';

@Injectable()
export class UpdateModelUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(id: string, data: ModelUpdatePayload): Promise<ModelEntity | null> {
    this.logger.info(`Updating model with id ${id}`);

    await this.modelsRepository.update(id, data);
    const model = await this.modelsRepository.findById(id);

    this.logger.info(`Model with id ${id} updated`);

    return model;
  }
}
