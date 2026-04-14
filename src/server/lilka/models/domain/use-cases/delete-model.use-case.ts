import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class DeleteModelUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting model: ${id}`);
    await this.modelsRepository.delete(id);
    this.logger.info(`Model ${id} deleted`);
  }
}
