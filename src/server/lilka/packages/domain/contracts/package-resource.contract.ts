import type { AgencyExportView, AgentExportView, CommandExportView, SkillExportView } from '../types/export-views';

export interface ModelLookupView {
  id: string;
  provider: { name: string };
}

export interface ToolLookupView {
  id: string;
  name: string;
}

export abstract class PackageResourceContract {
  abstract findAgencyForExport(id: string): Promise<AgencyExportView | null>;
  abstract findAgentForExport(id: string): Promise<AgentExportView | null>;
  abstract findSkillForExport(id: string): Promise<SkillExportView | null>;
  abstract findCommandsByAgentNames(agentNames: string[]): Promise<CommandExportView[]>;
  abstract findModelByNameWithProvider(name: string): Promise<ModelLookupView | null>;
  abstract findToolByName(name: string): Promise<ToolLookupView | null>;
}
