export type SkillFileExportView = { path: string; content: string };
export type SkillGroupExportView = { name: string };
export type SkillExportView = {
  name: string;
  description: string;
  group: SkillGroupExportView | null;
  files: SkillFileExportView[];
};
export type ModelProviderExportView = { name: string };
export type ModelExportView = { name: string; provider: ModelProviderExportView };
export type ToolExportView = { name: string };
export type AgentToolCallPermissionExportView = { kind: 'tool'; tool: ToolExportView };
export type AgentExportView = {
  name: string;
  description: string;
  systemPrompt: string;
  temperature: number | null;
  maxTokens: number | null;
  topP: number | null;
  presencePenalty: number | null;
  frequencyPenalty: number | null;
  model: ModelExportView | null;
  toolCallPermissions: AgentToolCallPermissionExportView[];
  skills: SkillExportView[];
};
export type StepExportView = {
  id: string;
  name: string;
  description: string | null;
  order: number;
  isQualityGate: boolean;
  maxRetries: number;
  numberOfReexecutions: number | null;
  returnToStep: { name: string } | null;
  parent: { name: string } | null;
  agent: AgentExportView | null;
  subAgency: AgencyExportView | null;
  parallelChildren: StepExportView[];
};
export type AgencyExportView = {
  id: string;
  name: string;
  description: string;
  outputFormat: string;
  steps: StepExportView[];
};
export type CommandExportView = {
  name: string;
  description: string;
  inputTemplate: string | null;
  agent: { name: string };
};

export type ModelLookupView = {
  id: string;
  provider: { name: string };
};

export type ToolLookupView = {
  id: string;
  name: string;
};

export abstract class PackageResourceContract {
  abstract findAgencyForExport(id: string): Promise<AgencyExportView | null>;
  abstract findAgentForExport(id: string): Promise<AgentExportView | null>;
  abstract findSkillForExport(id: string): Promise<SkillExportView | null>;
  abstract findCommandsByAgentNames(agentNames: string[]): Promise<CommandExportView[]>;
  abstract findModelByNameWithProvider(name: string): Promise<ModelLookupView | null>;
  abstract findToolByName(name: string): Promise<ToolLookupView | null>;
}
