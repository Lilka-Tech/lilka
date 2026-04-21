import { z } from 'zod';

export const PackageSkillFileSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
});

export const PackageSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  groupName: z.string().nullable(),
  files: z.array(PackageSkillFileSchema),
});

export const PackageModelRefSchema = z.object({
  providerName: z.string().min(1),
  modelName: z.string().min(1),
});

export const PackageToolRefSchema = z.object({
  toolName: z.string().min(1),
});

export const PackageAgentSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  systemPrompt: z.string(),
  temperature: z.number().nullable(),
  maxTokens: z.number().nullable(),
  topP: z.number().nullable(),
  presencePenalty: z.number().nullable(),
  frequencyPenalty: z.number().nullable(),
  modelRef: PackageModelRefSchema.nullable(),
  toolRefs: z.array(PackageToolRefSchema),
  skillRefs: z.array(z.string()),
});

export const PackageCommandSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  inputTemplate: z.string().nullable(),
  agentRef: z.string().min(1),
});

export interface PackageStepType {
  name: string;
  description: string | null;
  order: number;
  isQualityGate: boolean;
  maxRetries: number;
  numberOfReexecutions: number | null;
  returnToStepRef: string | null;
  parentRef: string | null;
  agentRef: string | null;
  subAgency: PackageAgencyType | null;
  parallelChildren: PackageStepType[];
}

export interface PackageAgencyType {
  name: string;
  description: string;
  outputFormat: 'md' | 'txt' | 'json';
  enableDirectChat: boolean;
  steps: PackageStepType[];
}

export const PackageStepSchema: z.ZodType<PackageStepType> = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    description: z.string().nullable(),
    order: z.number(),
    isQualityGate: z.boolean(),
    maxRetries: z.number(),
    numberOfReexecutions: z.number().nullable(),
    returnToStepRef: z.string().nullable(),
    parentRef: z.string().nullable(),
    agentRef: z.string().nullable(),
    subAgency: PackageAgencySchema.nullable(),
    parallelChildren: z.array(PackageStepSchema),
  }),
);

export const PackageAgencySchema: z.ZodType<PackageAgencyType> = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    description: z.string(),
    outputFormat: z.enum(['md', 'txt', 'json']),
    enableDirectChat: z.boolean(),
    steps: z.array(PackageStepSchema),
  }),
);

const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export const LilkaPackageSchema = z
  .object({
    manifestVersion: z.literal('1.0').default('1.0'),
    semver: z.string().regex(SEMVER_PATTERN, 'Deve seguir semver (ex. 1.0.0)'),
    entrypoint: z.object({
      kind: z.enum(['flow', 'agent', 'skill']),
      name: z.string().min(1),
    }),
    type: z.enum(['agency', 'agent', 'skill']),
    exportedAt: z.union([z.date(), z.string().datetime()]).transform((val) => (val instanceof Date ? val : new Date(val))),
    agency: PackageAgencySchema.optional(),
    agent: PackageAgentSchema.optional(),
    skill: PackageSkillSchema.optional(),
    agents: z.array(PackageAgentSchema),
    skills: z.array(PackageSkillSchema),
    commands: z.array(PackageCommandSchema),
  })
  .refine(
    (data) => {
      if (data.type === 'agency') return data.agency !== undefined;
      if (data.type === 'agent') return data.agent !== undefined;
      if (data.type === 'skill') return data.skill !== undefined;
      return false;
    },
    { message: 'Root entity must be present for the specified type' },
  )
  .refine(
    (data) => {
      if (data.type === 'agency') return data.entrypoint.kind === 'flow' && data.entrypoint.name === data.agency?.name;
      if (data.type === 'agent') return data.entrypoint.kind === 'agent' && data.entrypoint.name === data.agent?.name;
      if (data.type === 'skill') return data.entrypoint.kind === 'skill' && data.entrypoint.name === data.skill?.name;
      return false;
    },
    { message: 'entrypoint.name deve corresponder ao nome do artefato-raiz' },
  );

export type PackageSkillFile = z.infer<typeof PackageSkillFileSchema>;
export type PackageSkill = z.infer<typeof PackageSkillSchema>;
export type PackageModelRef = z.infer<typeof PackageModelRefSchema>;
export type PackageToolRef = z.infer<typeof PackageToolRefSchema>;
export type PackageAgent = z.infer<typeof PackageAgentSchema>;
export type PackageCommand = z.infer<typeof PackageCommandSchema>;
export type PackageStep = z.infer<typeof PackageStepSchema>;
export type PackageAgency = z.infer<typeof PackageAgencySchema>;
export type LilkaPackage = z.infer<typeof LilkaPackageSchema>;

export const MutationImportPackageInput = LilkaPackageSchema;
export const MutationValidatePackageInput = LilkaPackageSchema;

/**
 * Export input accepts either a bare id (legacy) OR a struct carrying the
 * semver that should stamp the resulting package.
 */
export const QueryExportInput = z.union([
  z.string(),
  z.object({ id: z.string(), semver: z.string().optional() }),
]);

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
