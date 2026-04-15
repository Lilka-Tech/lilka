import { Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { AgencyOutputWriterService } from '../services/agency-output-writer.service';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

@Injectable()
export class WriteAgencyOutputUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly outputWriter: AgencyOutputWriterService,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {
    this.logger.setContext(WriteAgencyOutputUseCase.name);
  }

  async execute(agencyId: string, output: string): Promise<void> {
    this.logger.info(`Writing output for agency: ${agencyId}`);
    const agency = await this.queryAgencyByIdUseCase.execute(agencyId);
    if (!agency) throw new NotFoundException(`Agency ${agencyId} not found`);
    await this.outputWriter.writeOutputFile(agency, output);
    this.logger.info(`Output written for agency ${agencyId}`);
  }
}
