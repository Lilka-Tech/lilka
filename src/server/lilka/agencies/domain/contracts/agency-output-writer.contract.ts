import type { AgencyEntity } from '../entities/agency.entity';

export abstract class AgencyOutputWriterContract {
  abstract writeOutputFile(agency: AgencyEntity, output: string): Promise<void>;
}
