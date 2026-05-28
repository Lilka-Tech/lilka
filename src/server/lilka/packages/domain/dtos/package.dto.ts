import { z } from 'zod';

export const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

export const PackageSkillFileSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
});
export type PackageSkillFile = z.infer<typeof PackageSkillFileSchema>;

export const PackageSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  groupName: z.string().nullable(),
  files: z.array(PackageSkillFileSchema),
});
export type PackageSkill = z.infer<typeof PackageSkillSchema>;

export const PackageModelRefSchema = z.object({
  providerName: z.string().min(1),
  modelName: z.string().min(1),
});
export type PackageModelRef = z.infer<typeof PackageModelRefSchema>;

export const PackageToolRefSchema = z.object({
  toolName: z.string().min(1),
});
export type PackageToolRef = z.infer<typeof PackageToolRefSchema>;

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
export type PackageAgent = z.infer<typeof PackageAgentSchema>;

export const PackageCommandSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  inputTemplate: z.string().nullable(),
  agentRef: z.string().min(1),
});
export type PackageCommand = z.infer<typeof PackageCommandSchema>;

export type PackageAgency = {
  name: string;
  description: string;
  outputFormat: string;
  steps: PackageStep[];
};

export type PackageStep = {
  name: string;
  description: string | null;
  order: number;
  isQualityGate: boolean;
  maxRetries: number;
  numberOfReexecutions: number | null;
  returnToStepRef: string | null;
  parentRef: string | null;
  agentRef: string | null;
  subAgency: PackageAgency | null;
  parallelChildren: PackageStep[];
};

export const PackageStepSchema: z.ZodType<PackageStep> = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    description: z.string().nullable(),
    order: z.number().int().min(0),
    isQualityGate: z.boolean(),
    maxRetries: z.number().int().min(0),
    numberOfReexecutions: z.number().nullable(),
    returnToStepRef: z.string().nullable(),
    parentRef: z.string().nullable(),
    agentRef: z.string().nullable(),
    subAgency: PackageAgencySchema.nullable(),
    parallelChildren: z.array(PackageStepSchema),
  }),
);

export const PackageAgencySchema: z.ZodType<PackageAgency> = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    description: z.string(),
    outputFormat: z.string().min(1),
    steps: z.array(PackageStepSchema),
  }),
);

export const LilkaPackageSchema = z
  .object({
    manifestVersion: z.literal('1.0'),
    semver: z.string().regex(SEMVER_PATTERN),
    entrypoint: z.object({
      kind: z.enum(['agency', 'agent', 'skill', 'flow']),
      name: z.string().min(1),
    }),
    type: z.enum(['agency', 'agent', 'skill']),
    exportedAt: z.coerce.date(),
    agency: PackageAgencySchema.optional(),
    agent: PackageAgentSchema.optional(),
    skill: PackageSkillSchema.optional(),
    agents: z.array(PackageAgentSchema),
    skills: z.array(PackageSkillSchema),
    commands: z.array(PackageCommandSchema),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'agency' && !value.agency) {
      ctx.addIssue({ code: 'custom', path: ['agency'], message: 'Agency package must include agency' });
    }
    if (value.type === 'agent' && !value.agent) {
      ctx.addIssue({ code: 'custom', path: ['agent'], message: 'Agent package must include agent' });
    }
    if (value.type === 'skill' && !value.skill) {
      ctx.addIssue({ code: 'custom', path: ['skill'], message: 'Skill package must include skill' });
    }
  });
export type LilkaPackage = z.infer<typeof LilkaPackageSchema>;
