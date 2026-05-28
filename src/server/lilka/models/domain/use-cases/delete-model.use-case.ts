import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class DeleteModelUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting model with id ${id}`);

    await this.modelsRepository.delete(id);

    this.logger.info(`Model with id ${id} deleted`);
  }
}
