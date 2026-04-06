import { z } from 'zod';

const PackageSkillFileSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
});

const PackageSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  groupName: z.string().nullable(),
  files: z.array(PackageSkillFileSchema),
});

const PackageModelRefSchema = z.object({
  providerName: z.string().min(1),
  modelName: z.string().min(1),
});

const PackageToolRefSchema = z.object({
  toolName: z.string().min(1),
  needsApproval: z.boolean(),
});

const PackageAgentSchema = z.object({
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

const PackageCommandSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  inputTemplate: z.string().nullable(),
  agentRef: z.string().min(1),
});

// NOTE: PackageStep and PackageAgency are recursive (steps contain sub-agencies which contain steps).
// z.lazy() is required for recursive schemas. The explicit type annotations are needed for Zod to infer correctly.

interface PackageStepType {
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

interface PackageAgencyType {
  name: string;
  description: string;
  outputFormat: 'md' | 'txt' | 'json';
  enableDirectChat: boolean;
  steps: PackageStepType[];
}

const PackageStepSchema: z.ZodType<PackageStepType> = z.lazy(() =>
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

const PackageAgencySchema: z.ZodType<PackageAgencyType> = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    description: z.string(),
    outputFormat: z.enum(['md', 'txt', 'json']),
    enableDirectChat: z.boolean(),
    steps: z.array(PackageStepSchema),
  }),
);

export const LilkaPackageSchema = z
  .object({
    version: z.literal('1.0'),
    type: z.enum(['agency', 'agent', 'skill']),
    exportedAt: z.string().datetime(),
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
  );

export {
  PackageSkillFileSchema,
  PackageSkillSchema,
  PackageAgentSchema,
  PackageAgencySchema,
  PackageStepSchema,
  PackageCommandSchema,
  PackageModelRefSchema,
  PackageToolRefSchema,
};

export type PackageSkillFile = z.infer<typeof PackageSkillFileSchema>;
export type PackageSkill = z.infer<typeof PackageSkillSchema>;
export type PackageAgent = z.infer<typeof PackageAgentSchema>;
export type PackageAgency = z.infer<typeof PackageAgencySchema>;
export type PackageStep = z.infer<typeof PackageStepSchema>;
export type PackageCommand = z.infer<typeof PackageCommandSchema>;
export type PackageModelRef = z.infer<typeof PackageModelRefSchema>;
export type PackageToolRef = z.infer<typeof PackageToolRefSchema>;
export type LilkaPackage = z.infer<typeof LilkaPackageSchema>;

export const MutationImportPackageInput = LilkaPackageSchema;
export const MutationImportPackageOutput = z.object({
  createdIds: z.record(z.string(), z.array(z.string())),
  warnings: z.array(z.string()),
});

export const MutationValidatePackageInput = LilkaPackageSchema;
export const MutationValidatePackageOutput = z.object({
  valid: z.boolean(),
  compatible: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const QueryExportInput = z.string();
export const QueryExportOutput = LilkaPackageSchema;
