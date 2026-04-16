import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository } from '../repositories/models.repository';
import type { ModelUpdateData } from '../types/model.type';
import { QueryModelByIdUseCase } from './query-model-by-id.use-case';

@Injectable()
export class UpdateModelUseCase {
  constructor(
    private readonly modelsRepository: ModelsRepository,
    private readonly queryModelByIdUseCase: QueryModelByIdUseCase,
    private readonly logger: PinoLogger,
  ) {}

  async execute(id: string, data: ModelUpdateData): Promise<ModelEntity | null> {
    this.logger.info(`input=${JSON.stringify({ id })}`);
    try {
      await this.modelsRepository.update(id, data);
      const result = await this.queryModelByIdUseCase.execute(id);
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
