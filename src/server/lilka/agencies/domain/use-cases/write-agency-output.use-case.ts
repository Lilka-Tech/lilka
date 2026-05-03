import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import { Result } from '@/server/shared/types/result-helper.type';
import { AgencyOutputWriterContract } from '../contracts/agency-output-writer.contract';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

@Injectable()
export class WriteAgencyOutputUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly outputWriter: AgencyOutputWriterContract,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(agencyId: string, output: string): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify({ agencyId })}`, async () => {
      const [agency, error] = await this.queryAgencyByIdUseCase.execute(agencyId);
      if (error || !agency) {
        throw error || new NotFoundException(`Agency ${agencyId} not found`);
      }
      await this.outputWriter.writeOutputFile(agency, output);
    });
  }
}
