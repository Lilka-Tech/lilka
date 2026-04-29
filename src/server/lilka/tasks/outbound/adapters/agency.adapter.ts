import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { SharedAgency } from '@/server/shared/types/agency.type';
import type { Result } from '@/server/shared/types/result-helper.type';
import { AgencyContract } from '../../domain/contracts/agency.contract';

@Injectable()
export class AgencyAdapter implements AgencyContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async queryAgencyById(id: string): Promise<Result<SharedAgency>> {
    this.logger.info(`id=${id}`);
    try {
      const result = await this.queryAgencyByIdUseCase.execute(id);
      if (!result) {
        this.logger.info(`completed (not found)`);
        return ResultHelper.fail(new Error(`Agency ${id} not found`));
      }
      const shared: SharedAgency = {
        id: result.id,
        name: result.name,
        description: result.description,
        outputPath: result.outputPath,
        outputFormat: result.outputFormat,
        parentAgencyId: result.parentAgencyId,
        triggerFolder: result.triggerFolder,
        enableDirectChat: result.enableDirectChat,
        steps: (result.steps ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description,
          order: s.order,
          agent: s.agent ? { id: s.agent.id, name: s.agent.name } : null,
          isQualityGate: s.isQualityGate,
          returnToStepId: s.returnToStepId ?? null,
          maxRetries: s.maxRetries,
        })),
      };
      this.logger.info(`completed`);
      return ResultHelper.ok(shared);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
