import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import type { StepKind } from '@/server/shared/constants/step-kind.constants';
import type { SharedAgency, SharedAgencyStep, StepStationConfig } from '@/server/shared/types/agency.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyContract } from '../../domain/contracts/agency.contract';

type SharedStepSource = {
  id: string;
  name: string;
  description?: string | null;
  stepKind?: StepKind;
  agent?: { id: string; name: string } | null;
  subAgency?: { id: string; name: string } | null;
  parentId?: string | null;
  returnStepId?: string | null;
  numberOfReexecutions?: number | null;
  allowedNextStepIds?: string[];
  maxRetries?: number;
  stationConfig?: StepStationConfig | null;
  parallelChildren?: SharedStepSource[];
};

@Injectable()
export class AgencyAdapter implements AgencyContract {
  constructor(
    @InjectPinoLogger(AgencyAdapter.name)
    private readonly logger: PinoLogger,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async queryAgencyById(id: string): Promise<SharedAgency | null> {
    this.logger.info(`id=${id}`);
    const agency = await this.queryAgencyByIdUseCase.execute(id as UUID);
    if (!agency) {
      this.logger.debug(`completed (not found)`);
      return null;
    }
    const shared: SharedAgency = {
      id: agency.id,
      name: agency.name,
      description: agency.description,
      outputPath: agency.outputPath,
      outputFormat: agency.outputFormat,
      parentAgencyId: agency.parentAgencyId,
      entryStepId: agency.entryStepId,
      cloudEnabled: agency.cloudEnabled,
      continuousLoop: Boolean(agency.continuousLoop),
      steps: (agency.steps ?? []).map((s: SharedStepSource) => this.toSharedStep(s)),
    };
    this.logger.debug(`completed`);
    return shared;
  }

  private toSharedStep(step: SharedStepSource): SharedAgencyStep {
    return {
      id: step.id,
      name: step.name,
      description: step.description,
      agent: step.agent ? { id: step.agent.id, name: step.agent.name } : null,
      subAgency: step.subAgency ? { id: step.subAgency.id, name: step.subAgency.name } : null,
      parentId: step.parentId ?? null,
      returnStepId: step.returnStepId ?? null,
      numberOfReexecutions: step.numberOfReexecutions ?? null,
      stepKind: step.stepKind ?? 'normal',
      allowedNextStepIds: step.allowedNextStepIds ?? [],
      maxRetries: step.maxRetries,
      stationConfig: step.stationConfig ?? null,
      parallelChildren: step.parallelChildren?.map((child) => this.toSharedStep(child)),
    };
  }
}
