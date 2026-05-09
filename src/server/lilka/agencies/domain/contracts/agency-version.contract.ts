import { AgencyEntity } from '../entities/agency.entity';

export abstract class AgencyVersionContract {
  abstract createVersion(data: AgencyEntity): Promise<void>;
  abstract updateVersion(data: AgencyEntity): Promise<void>;
}
