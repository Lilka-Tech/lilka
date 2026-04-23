import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ModelServiceContract as ModelsModuleModelServiceContract } from '@/server/lilka/models/domain/contracts/model-service.contract';
import type { Result } from '@/server/shared/types/result-helper.type';
import { ModelServiceContract } from '../../domain/contracts/model-service.contract';
import type { AgentEntity } from '../../domain/entities/agent.entity';

type AgentModel = NonNullable<AgentEntity['model']>;

@Injectable()
export class ModelServiceAdapter implements ModelServiceContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly modelsService: ModelsModuleModelServiceContract,
  ) {}

  async findById(id: string): Promise<Result<AgentModel | null>> {
    this.logger.info(`input=${id}`);
    const result = await this.modelsService.findById(id);
    this.logger.info('completed');
    return result as Result<AgentModel | null>;
  }
}
