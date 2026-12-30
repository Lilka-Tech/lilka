import { z } from 'zod';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';

const EvalSuiteKindSchema = z.enum(['capability', 'regression']);
export type EvalSuiteKind = z.infer<typeof EvalSuiteKindSchema>;

const EvalTrialVariantSchema = z.enum(['baseline', 'candidate', 'without_skill', 'with_skill']);
export type EvalTrialVariant = z.infer<typeof EvalTrialVariantSchema>;

const EvalThresholdSchema = z
  .object({
    minPassRate: z.number().min(0).max(1).optional(),
    minPassPowK: z.number().min(0).max(1).optional(),
    maxCostUsd: z.number().nonnegative().optional(),
    timeoutMs: z.number().int().positive().max(600_000).optional(),
  })
  .strict();

const EvalSandboxConfigSchema = z
  .object({
    allowShell: z.boolean().default(false),
    allowedTools: z.array(z.string().min(1)).optional(),
    allowNetwork: z.boolean().default(false),
    copyFixtures: z.boolean().default(true),
  })
  .strict();

export const EvalSuiteSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(96)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: z.string().min(1).max(200),
    description: z.string().max(2000).optional(),
    targetType: z.nativeEnum(EvalTargetType),
    targetRef: z.string().min(1).max(256),
    mode: z.nativeEnum(EvalRunMode).default(EvalRunMode.LIGHTWEIGHT),
    kind: EvalSuiteKindSchema.default('regression'),
    trials: z.number().int().min(1).max(20).default(1),
    thresholds: EvalThresholdSchema.default({}),
    sandbox: EvalSandboxConfigSchema.default({ allowShell: false, allowNetwork: false, copyFixtures: true }),
    judgeModel: z.string().min(1).max(200).optional(),
    tags: z.array(z.string().min(1).max(64)).default([]),
  })
  .strict();
export type EvalSuiteDefinition = z.infer<typeof EvalSuiteSchema>;

const DeterministicGraderSchema = z.discriminatedUnion('type', [
  z.object({ id: z.string().optional(), type: z.literal('regex'), pattern: z.string().min(1), flags: z.string().optional(), negate: z.boolean().optional() }),
  z.object({
    id: z.string().optional(),
    type: z.literal('contains'),
    value: z.string().min(1),
    caseSensitive: z.boolean().optional(),
    negate: z.boolean().optional(),
  }),
  z.object({ id: z.string().optional(), type: z.literal('exact_match'), expected: z.string(), trim: z.boolean().optional() }),
  z.object({ id: z.string().optional(), type: z.literal('json_schema'), schema: z.record(z.string(), z.unknown()) }),
  z.object({ id: z.string().optional(), type: z.literal('tool_called'), toolName: z.string().min(1), minCount: z.number().int().positive().optional() }),
  z.object({ id: z.string().optional(), type: z.literal('tool_not_called'), toolName: z.string().min(1) }),
  z.object({ id: z.string().optional(), type: z.literal('skill_triggered'), skillSlug: z.string().min(1), expected: z.boolean().default(true) }),
  z.object({
    id: z.string().optional(),
    type: z.literal('command'),
    command: z.string().min(1),
    expectedExitCode: z.number().int().default(0),
    stdoutContains: z.string().optional(),
  }),
  z.object({ id: z.string().optional(), type: z.literal('file_exists'), path: z.string().min(1), negate: z.boolean().optional() }),
  z.object({ id: z.string().optional(), type: z.literal('file_contains'), path: z.string().min(1), value: z.string().min(1), negate: z.boolean().optional() }),
  z.object({
    id: z.string().optional(),
    type: z.literal('git_diff_matches'),
    pattern: z.string().min(1),
    flags: z.string().optional(),
    negate: z.boolean().optional(),
  }),
]);

const LlmJudgeGraderSchema = z.object({
  id: z.string().optional(),
  type: z.literal('llm_judge'),
  rubric: z.string().min(1).max(4000),
  judgeModel: z.string().min(1).max(200).optional(),
});

const HumanGraderSchema = z.object({
  id: z.string().optional(),
  type: z.literal('human'),
  instructions: z.string().min(1).max(2000),
});

export const EvalGraderSchema = z.union([DeterministicGraderSchema, LlmJudgeGraderSchema, HumanGraderSchema]);
export type EvalGraderSpec = z.infer<typeof EvalGraderSchema>;

const EvalTriggerTestsSchema = z
  .object({
    shouldTrigger: z.array(z.string().min(1)).default([]),
    shouldNotTrigger: z.array(z.string().min(1)).default([]),
  })
  .strict();

export const EvalCaseSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .max(96)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: z.string().min(1).max(200),
    prompt: z.string().min(1),
    tags: z.array(z.string().min(1).max(64)).default([]),
    setup: z.record(z.string(), z.unknown()).optional(),
    triggerTests: EvalTriggerTestsSchema.optional(),
    compareSkillLift: z.boolean().default(false),
    graders: z.array(EvalGraderSchema).default([]),
  })
  .strict();
export type EvalCaseDefinition = z.infer<typeof EvalCaseSchema>;

export type EvalGraderResult = {
  graderId: string;
  layer: 'code' | 'llm_judge' | 'human';
  type: EvalGraderSpec['type'];
  passed: boolean;
  score: number;
  reason: string;
};

export type EvalHumanOverride = {
  passed: boolean;
  note: string | null;
  reviewerPrincipalId: string | null;
  updatedAt: string;
};

export type EvalRunSummary = {
  totalTrials: number;
  passedTrials: number;
  passRate: number;
  passAtK: number;
  passPowK: number;
  baselinePassRate?: number | null;
  candidatePassRate?: number | null;
  delta?: number | null;
  withoutSkillPassRate?: number | null;
  withSkillPassRate?: number | null;
  skillLift?: number | null;
  thresholdPassed: boolean;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  durationMs: number;
};

export type LoadedEvalSuite = {
  scope: 'project' | 'user';
  slug: string;
  suiteDir: string;
  fixturesDir: string;
  suite: EvalSuiteDefinition;
  cases: EvalCaseDefinition[];
  fixtureFiles: string[];
};
