import type { AgentExportView } from '../types/export-views';
import type { PackageAgent } from '../types/package.types';

export abstract class AgentPackageMapperContract {
  abstract toPackageAgent(agent: AgentExportView): PackageAgent;
}
