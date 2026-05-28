import { z } from 'zod';
import {
  LilkaPackageSchema,
  PackageAgencySchema,
  PackageAgentSchema,
  PackageCommandSchema,
  PackageModelRefSchema,
  PackageSkillFileSchema,
  PackageSkillSchema,
  PackageStepSchema,
  PackageToolRefSchema,
  SEMVER_PATTERN,
} from '@/server/lilka/packages/domain/types/package.types';

export type {
  LilkaPackage,
  PackageAgency,
  PackageAgent,
  PackageCommand,
  PackageModelRef,
  PackageSkill,
  PackageSkillFile,
  PackageStep,
  PackageToolRef,
} from '@/server/lilka/packages/domain/types/package.types';

export {
  LilkaPackageSchema,
  PackageAgencySchema,
  PackageAgentSchema,
  PackageCommandSchema,
  PackageModelRefSchema,
  PackageSkillFileSchema,
  PackageSkillSchema,
  PackageStepSchema,
  PackageToolRefSchema,
  SEMVER_PATTERN,
};

export const MutationImportPackageInput = LilkaPackageSchema;
export const MutationValidatePackageInput = LilkaPackageSchema;

export const QueryExportInput = z.union([z.string(), z.object({ id: z.string(), semver: z.string().optional() })]);
export type QueryExportInputType = z.infer<typeof QueryExportInput>;

export const MutationImportPackageOutput = z.object({
  createdIds: z.record(z.string(), z.array(z.string())),
  warnings: z.array(z.string()),
});

export const MutationValidatePackageOutput = z.object({
  valid: z.boolean(),
  compatible: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const QueryExportOutput = LilkaPackageSchema;

export const PackageValidationResultSchema = z.object({
  valid: z.boolean(),
  compatible: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});
export type PackageValidationResult = z.infer<typeof PackageValidationResultSchema>;

export const PackageImportResultSchema = z.object({
  createdIds: z.record(z.string(), z.array(z.string())),
  warnings: z.array(z.string()),
});
export type PackageImportResult = z.infer<typeof PackageImportResultSchema>;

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

export type AgentImporterRefs = {
  modelId: string | null;
  skillIds: string[];
};

export type ModelLookupView = {
  id: string;
  provider: { name: string };
};

export type ToolLookupView = {
  id: string;
  name: string;
};

export type StepImporterRefs = {
  agencyId: string;
  agentId: string | null;
  subAgencyId: string | null;
  parentId: string | null;
};
