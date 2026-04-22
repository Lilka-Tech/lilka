/**
 * Narrow projection types consumed by the export-* use-cases.
 *
 * These describe the minimum shape needed by the domain layer WITHOUT
 * importing TypeORM entities from other modules. The `PackageRepository`
 * (inside this module) is responsible for projecting raw entities onto
 * these views before returning.
 *
 * Only include fields actually consumed by the export use-cases and the
 * outbound mappers — keep the surface minimal.
 */

export interface SkillFileExportView {
  path: string;
  content: string;
}

export interface SkillGroupExportView {
  name: string;
}

export interface SkillExportView {
  name: string;
  description: string;
  group: SkillGroupExportView | null;
  files: SkillFileExportView[];
}

export interface ModelProviderExportView {
  name: string;
}

export interface ModelExportView {
  name: string;
  provider: ModelProviderExportView;
}

export interface ToolExportView {
  name: string;
}

export interface AgentToolPermissionExportView {
  tool: ToolExportView;
}

export interface AgentExportView {
  name: string;
  description: string;
  systemPrompt: string;
  temperature: number | null;
  maxTokens: number | null;
  topP: number | null;
  presencePenalty: number | null;
  frequencyPenalty: number | null;
  model: ModelExportView | null;
  toolPermissions: AgentToolPermissionExportView[];
  skills: SkillExportView[];
}

export interface StepExportView {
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
}

export interface AgencyExportView {
  id: string;
  name: string;
  description: string;
  outputFormat: string;
  enableDirectChat: boolean;
  steps: StepExportView[];
}

export interface CommandExportView {
  name: string;
  description: string;
  inputTemplate: string | null;
  agent: { name: string };
}
