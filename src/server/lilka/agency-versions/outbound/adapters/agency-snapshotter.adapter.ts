import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { QueryStepsByAgencyUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps-by-agency.use-case';
import { AgencySnapshotterContract } from '../../domain/contracts/agency-snapshotter.contract';
import type { SnapshotData, StepSnapshotData } from '../../domain/types/snapshot.type';

@Injectable()
export class AgencySnapshotterAdapter extends AgencySnapshotterContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
  ) {
    super();
  }

  async takeSnapshot(agencyId: string): Promise<SnapshotData> {
    this.logger.info(`agencyId=${agencyId}`);
    try {
      const agency = await this.queryAgencyByIdUseCase.execute(agencyId);
      if (!agency) {
        this.logger.error(`error=Agency ${agencyId} not found`);
        throw new NotFoundException(`Agency ${agencyId} not found`);
      }
      const steps = await this.queryStepsByAgencyUseCase.execute(agencyId);
      const idToName = new Map(steps.map((s) => [s.id, s.name]));
      const stepSnapshots: StepSnapshotData[] = steps.map((s) => ({
        name: s.name,
        description: s.description ?? null,
        order: s.order,
        agentId: s.agentId ?? null,
        subAgencyId: s.subAgencyId ?? null,
        parentStepName: s.parentId ? (idToName.get(s.parentId) ?? null) : null,
        returnToStepName: s.returnToStepId ? (idToName.get(s.returnToStepId) ?? null) : null,
        isQualityGate: s.isQualityGate,
        maxRetries: s.maxRetries,
        numberOfReexecutions: s.numberOfReexecutions ?? null,
      }));
      const result: SnapshotData = {
        name: agency.name,
        description: agency.description,
        outputPath: agency.outputPath ?? null,
        outputFormat: agency.outputFormat,
        enableDirectChat: agency.enableDirectChat,
        steps: stepSnapshots,
      };
      this.logger.info(`completed steps=${stepSnapshots.length}`);
      return result;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }
}
