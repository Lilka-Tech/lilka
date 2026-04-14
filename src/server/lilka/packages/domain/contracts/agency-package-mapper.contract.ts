import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import type { PackageAgency } from '../types/package.types';

export abstract class AgencyPackageMapperContract {
  abstract toPackageAgency(agency: AgencyEntity): PackageAgency;
}
