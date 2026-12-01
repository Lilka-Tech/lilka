import { z } from 'zod';
import { validateAgentPromptTemplate } from './agent-prompt-template';

const QuestionIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_.:-]{1,128}$/);

export const HookDecisionQuestionSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('noul'),
      id: QuestionIdSchema,
      prompt: z.string().trim().min(1).max(4_000),
      trueDescription: z.string().trim().max(500).optional(),
      falseDescription: z.string().trim().max(500).optional(),
    })
    .strict(),
  z
    .object({
      kind: z.literal('choice'),
      id: QuestionIdSchema,
      prompt: z.string().trim().min(1).max(4_000),
      options: z
        .array(
          z
            .object({
              id: QuestionIdSchema,
              description: z.string().trim().min(1).max(1_000),
            })
            .strict(),
        )
        .min(1)
        .max(64),
    })
    .strict(),
  z
    .object({
      kind: z.literal('score'),
      id: QuestionIdSchema,
      prompt: z.string().trim().min(1).max(4_000),
      legend: z
        .array(
          z
            .object({
              id: QuestionIdSchema,
              label: z.string().trim().min(1).max(200),
              value: z.number().int().min(0).max(32),
            })
            .strict(),
        )
        .min(2)
        .max(10),
    })
    .strict(),
]);

export const HookDecisionPreludeSchema = z
  .object({
    inputTemplate: z.string().max(100_000).refine(validateAgentPromptTemplate, 'HOOK_AGENT_PROMPT_VARIABLE_UNSUPPORTED'),
    questions: z.array(HookDecisionQuestionSchema).min(1).max(8),
  })
  .strict()
  .superRefine((prelude, ctx) => {
    const ids = new Set<string>();
    for (const [index, question] of prelude.questions.entries()) {
      if (ids.has(question.id)) {
        ctx.addIssue({ code: 'custom', message: 'HOOK_DECISION_QUESTION_DUPLICATE_ID', path: ['questions', index, 'id'] });
      }
      ids.add(question.id);
    }
  });

export type HookDecisionPrelude = z.infer<typeof HookDecisionPreludeSchema>;
export type HookDecisionQuestion = z.infer<typeof HookDecisionQuestionSchema>;

/** Maps prelude answers into hook metadata under `decision.<id>`. */
export type HookDecisionMetadata = Record<
  string,
  {
    probability?: number;
    choice?: string;
    score?: number;
    confidence?: number;
  }
>;

export function isDecisionMetadataPath(path: string): boolean {
  return /^decision\.[A-Za-z0-9_.:-]{1,128}\.(probability|choice|score|confidence)$/.test(path);
}
