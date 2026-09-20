import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import type { Repository } from 'typeorm';
import { DecisionModelEntity } from '@/server/lilka/cognitive-runtime/domain/entities/decision-model.entity';

/** Lists the global System 1 decision-model catalog (e.g. Fake, Jev) for the ConfigTab selector. */
@Injectable()
export class QueryDecisionModelsUseCase {
  constructor(
    @InjectPinoLogger(QueryDecisionModelsUseCase.name)
    private readonly logger: PinoLogger,
    @InjectRepository(DecisionModelEntity)
    private readonly decisionModels: Repository<DecisionModelEntity>,
  ) {}

  async execute(): Promise<DecisionModelEntity[]> {
    this.logger.info('Querying decision models');
    return this.decisionModels.find({ order: { name: 'ASC' } });
  }
}
