import type { AgencyExportView, AgentExportView, CommandExportView, ModelLookupView, SkillExportView, ToolLookupView } from '../dtos/package.dto';

export abstract class PackageResourceContract {
  abstract findAgencyForExport(id: string): Promise<AgencyExportView | null>;
  abstract findAgentForExport(id: string): Promise<AgentExportView | null>;
  abstract findSkillForExport(id: string): Promise<SkillExportView | null>;
  abstract findCommandsByAgentNames(agentNames: string[]): Promise<CommandExportView[]>;
  abstract findModelByNameWithProvider(name: string): Promise<ModelLookupView | null>;
  abstract findToolByName(name: string): Promise<ToolLookupView | null>;
}
