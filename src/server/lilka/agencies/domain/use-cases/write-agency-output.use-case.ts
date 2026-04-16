import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyOutputWriterContract } from '../contracts/agency-output-writer.contract';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

@Injectable()
export class WriteAgencyOutputUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly outputWriter: AgencyOutputWriterContract,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(agencyId: string, output: string): Promise<void> {
    this.logger.info(`input=${JSON.stringify({ agencyId })}`);
    try {
      const agency = await this.queryAgencyByIdUseCase.execute(agencyId);
      if (!agency) {
        this.logger.error(`error=Agency ${agencyId} not found`);
        throw new NotFoundException(`Agency ${agencyId} not found`);
      }
      await this.outputWriter.writeOutputFile(agency, output);
      this.logger.info(`completed`);
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
