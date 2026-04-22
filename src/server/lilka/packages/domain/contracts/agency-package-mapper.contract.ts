import type { AgencyExportView } from '../types/export-views';
import type { PackageAgency } from '../types/package.types';

export abstract class AgencyPackageMapperContract {
  abstract toPackageAgency(agency: AgencyExportView): PackageAgency;
}
