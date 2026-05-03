import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { SharedAgency, SharedAgencyStep } from '@/server/shared/types/agency.type';
import type { Result } from '@/server/shared/types/result-helper.type';
import { AgencyContract } from '../../domain/contracts/agency.contract';

type SharedStepSource = {
  id: string;
  name: string;
  description?: string | null;
  order: number;
  agent?: { id: string; name: string } | null;
  subAgency?: { id: string; name: string } | null;
  parentId?: string | null;
  numberOfReexecutions?: number | null;
  isQualityGate?: boolean;
  returnToStepId?: string | null;
  maxRetries?: number;
  parallelChildren?: SharedStepSource[];
};

@Injectable()
export class AgencyAdapter implements AgencyContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async queryAgencyById(id: string): Promise<Result<SharedAgency>> {
    this.logger.info(`id=${id}`);
    try {
      const [agency, err] = await this.queryAgencyByIdUseCase.execute(id);
      if (err || !agency) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(err || new Error(`Agency ${id} not found`));
      }
      const shared: SharedAgency = {
        id: agency.id,
        name: agency.name,
        description: agency.description,
        outputPath: agency.outputPath,
        outputFormat: agency.outputFormat,
        parentAgencyId: agency.parentAgencyId,
        triggerFolder: agency.triggerFolder,
        steps: (agency.steps ?? []).map((s: SharedStepSource) => this.toSharedStep(s)),
      };
      this.logger.info(`completed`);
      return ResultHelper.ok(shared);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  private toSharedStep(step: SharedStepSource): SharedAgencyStep {
    return {
      id: step.id,
      name: step.name,
      description: step.description,
      order: step.order,
      agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
      subAgency: step.subAgency ? { id: step.subAgency.id, name: step.subAgency.name } : null,
      parentId: step.parentId ?? null,
      numberOfReexecutions: step.numberOfReexecutions ?? null,
      isQualityGate: step.isQualityGate,
      returnToStepId: step.returnToStepId ?? null,
      maxRetries: step.maxRetries,
      parallelChildren: step.parallelChildren?.map((child) => this.toSharedStep(child)),
    };
  }
}
