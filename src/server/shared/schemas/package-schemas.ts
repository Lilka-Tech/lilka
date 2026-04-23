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

export const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

export const LilkaPackageSchema = z
  .object({
    /** Package manifest layout version. Always '1.0' for this schema version. */
    manifestVersion: z.literal('1.0').default('1.0'),
    /** Content semver for THIS package. Required (Tier-0 2026-04-21). */
    semver: z.string().regex(SEMVER_PATTERN, 'Deve seguir semver (ex. 1.0.0 ou 1.2.3-beta)'),
    /**
     * Named entrypoint. For `type === 'agency'` this is the flow name
     * (= root agency.name); for agent/skill packages it's the agent/skill
     * name. NÃO é um id: consumers resolve by name after import.
     */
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
  .superRefine((data, ctx) => {
    // Stage 1: root entity presence. If the root is missing, the entrypoint
    // check below would be redundant/noisy — short-circuit.
    const rootFor = (type: 'agency' | 'agent' | 'skill') => {
      if (type === 'agency') return data.agency;
      if (type === 'agent') return data.agent;
      return data.skill;
    };
    const root = rootFor(data.type);
    if (!root) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [data.type],
        message: `Root entity '${data.type}' must be present for type='${data.type}'`,
      });
      return;
    }

    // Stage 2: entrypoint must match the root entity name + kind.
    const expectedKind = data.type === 'agency' ? 'flow' : data.type;
    const rootName = (root as { name: string }).name;
    if (data.entrypoint.kind !== expectedKind) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['entrypoint', 'kind'],
        message: `entrypoint.kind deve ser '${expectedKind}' para type='${data.type}'`,
      });
    }
    if (data.entrypoint.name !== rootName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['entrypoint', 'name'],
        message: `entrypoint.name ('${data.entrypoint.name}') deve ser igual ao nome do artefato-raiz ('${rootName}')`,
      });
    }
  });

export type PackageSkillFile = z.infer<typeof PackageSkillFileSchema>;
export type PackageSkill = z.infer<typeof PackageSkillSchema>;
export type PackageAgent = z.infer<typeof PackageAgentSchema>;
export type PackageAgency = z.infer<typeof PackageAgencySchema>;
export type PackageStep = z.infer<typeof PackageStepSchema>;
export type PackageCommand = z.infer<typeof PackageCommandSchema>;
export type PackageModelRef = z.infer<typeof PackageModelRefSchema>;
export type PackageToolRef = z.infer<typeof PackageToolRefSchema>;
export type LilkaPackage = z.infer<typeof LilkaPackageSchema>;
