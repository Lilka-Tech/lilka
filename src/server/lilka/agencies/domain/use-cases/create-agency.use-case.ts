import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { StepContract } from '../contracts/step.contract';
import { AgencyEntity } from '../entities/agency.entity';
import { AgencyRepository } from '../repositories/agency.repository';
import type { AgencyCreateData } from '../types/agency.type';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

export type { AgencyCreateData };

@Injectable()
export class CreateAgencyUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly agencyRepository: AgencyRepository,
    private readonly stepService: StepContract,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(data: AgencyCreateData): Promise<AgencyEntity> {
    this.logger.info(`input=${JSON.stringify({ name: data.name })}`);
    try {
      const saved = await this.agencyRepository.create(data as Partial<AgencyEntity>);

      await this.stepService.createStep({
        agencyId: saved.id,
        name: 'Entrypoint',
        description: 'Ponto de entrada da agência. Configure o agente que processará o input inicial.',
        order: 0,
      });

      await this.stepService.createStep({
        agencyId: saved.id,
        name: 'Output',
        description: 'Saída final da agência.',
        order: 1,
      });

      const result = await this.queryAgencyByIdUseCase.execute(saved.id);
      if (!result) {
        this.logger.error(`error=Agency ${saved.id} not found after creation`);
        throw new NotFoundException(`Agency ${saved.id} not found`);
      }
      this.logger.info(`completed`);
      return result;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
