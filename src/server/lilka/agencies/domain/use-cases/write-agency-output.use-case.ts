import { Injectable, Logger } from '@nestjs/common';
import { AgencyNotFoundError } from '../errors/agency-not-found.error';
import { AgencyOutputWriterService } from '../services/agency-output-writer.service';
import { QueryAgencyByIdUseCase } from './query-agency-by-id.use-case';

@Injectable()
export class WriteAgencyOutputUseCase {
  private readonly logger = new Logger(WriteAgencyOutputUseCase.name);

  constructor(
    private readonly outputWriter: AgencyOutputWriterService,
    private readonly queryAgencyByIdUseCase: QueryAgencyByIdUseCase,
  ) {}

  async execute(agencyId: string, output: string): Promise<void> {
    this.logger.log(`Writing output for agency: ${agencyId}`);
    const agency = await this.queryAgencyByIdUseCase.execute(agencyId);
    if (!agency) throw new AgencyNotFoundError(agencyId);
    await this.outputWriter.writeOutputFile(agency, output);
    this.logger.log(`Output written for agency ${agencyId}`);
  }
}
