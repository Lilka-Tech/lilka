export interface NativeDotAgentsToolSeedSpec {
  readonly slug: string;
  readonly packSlug: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly readOnly?: boolean;
  readonly timeoutMs?: number;
  readonly source: string;
}

export const DECISIONS_TOOL_SPECS: readonly NativeDotAgentsToolSeedSpec[] = [
  {
    slug: 'decide_predicate',
    packSlug: 'decisions',
    description:
      'Evaluate a calibrated boolean hypothesis (true/false + probability + confidence) against a given state using the configured Decisions (System 1) model.',
    tags: ['decisions', 'predicate', 'probability'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'decide_predicate',
  description:
    'Evaluate a calibrated boolean hypothesis (true/false + probability + confidence) against a given state using the configured Decisions (System 1) model.',
  pack: 'decisions',
  tags: ['decisions', 'predicate', 'probability'],
  readOnly: true,
  input: z.object({
    prompt: z.string().min(1).describe('Yes/No question or hypothesis to evaluate.'),
    state: z.string().min(1).describe('Context, text, diff, or state to evaluate against.'),
    trueDescription: z.string().optional().describe('Optional rubric describing when the answer should be true.'),
    falseDescription: z.string().optional().describe('Optional rubric describing when the answer should be false.'),
  }),
  async execute(input, ctx) {
    if (!ctx.decisions) {
      return {
        error:
          'No Decisions model is configured. Select a Decisions model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'decisions_model_unconfigured',
      };
    }
    return ctx.decisions.predicate({
      prompt: input.prompt,
      state: input.state,
      ...(input.trueDescription ? { trueDescription: input.trueDescription } : {}),
      ...(input.falseDescription ? { falseDescription: input.falseDescription } : {}),
      signal: ctx.signal,
    });
  },
});
`,
  },
  {
    slug: 'decide_choice',
    packSlug: 'decisions',
    description:
      'Choose one option from a closed set of labeled choices with calibrated probabilities and confidence using the configured Decisions (System 1) model.',
    tags: ['decisions', 'choice', 'classification'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'decide_choice',
  description:
    'Choose one option from a closed set of labeled choices with calibrated probabilities and confidence using the configured Decisions (System 1) model.',
  pack: 'decisions',
  tags: ['decisions', 'choice', 'classification'],
  readOnly: true,
  input: z.object({
    prompt: z.string().min(1).describe('Decision question or routing instruction.'),
    state: z.string().min(1).describe('Context or payload to classify.'),
    options: z
      .array(
        z.object({
          id: z.string().min(1).describe('Stable machine-readable option identifier.'),
          description: z.string().min(1).describe('Clear criteria for selecting this option.'),
        }),
      )
      .min(2)
      .max(32)
      .describe('Closed set of candidate options.'),
  }),
  async execute(input, ctx) {
    if (!ctx.decisions) {
      return {
        error:
          'No Decisions model is configured. Select a Decisions model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'decisions_model_unconfigured',
      };
    }
    return ctx.decisions.choice({
      prompt: input.prompt,
      state: input.state,
      options: input.options,
      signal: ctx.signal,
    });
  },
});
`,
  },
  {
    slug: 'decide_score',
    packSlug: 'decisions',
    description:
      'Score a given state against a numeric rubric/legend returning the expected score, level probabilities, and confidence via the Decisions (System 1) model.',
    tags: ['decisions', 'score', 'evaluation'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'decide_score',
  description:
    'Score a given state against a numeric rubric/legend returning the expected score, level probabilities, and confidence via the Decisions (System 1) model.',
  pack: 'decisions',
  tags: ['decisions', 'score', 'evaluation'],
  readOnly: true,
  input: z.object({
    prompt: z.string().min(1).describe('Scoring instruction or criterion.'),
    state: z.string().min(1).describe('Text, artifact, or context to score.'),
    legend: z
      .array(
        z.object({
          id: z.string().min(1),
          label: z.string().min(1),
          value: z.number(),
        }),
      )
      .min(2)
      .max(12)
      .describe('Ordered rubric levels mapping labels to numeric scores.'),
  }),
  async execute(input, ctx) {
    if (!ctx.decisions) {
      return {
        error:
          'No Decisions model is configured. Select a Decisions model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'decisions_model_unconfigured',
      };
    }
    return ctx.decisions.score({
      prompt: input.prompt,
      state: input.state,
      legend: input.legend,
      signal: ctx.signal,
    });
  },
});
`,
  },
  {
    slug: 'decide_batch_rank',
    packSlug: 'decisions',
    description:
      'Evaluate and rank a batch of items by calibrated probability (predicate mode) or rubric score (score mode) using the configured Decisions (System 1) model.',
    tags: ['decisions', 'ranking', 'triage'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

const DEFAULT_LEGEND = [
  { id: '1', label: 'Very low', value: 1 },
  { id: '2', label: 'Low', value: 2 },
  { id: '3', label: 'Medium', value: 3 },
  { id: '4', label: 'High', value: 4 },
  { id: '5', label: 'Very high', value: 5 },
];

export default defineTool({
  name: 'decide_batch_rank',
  description:
    'Evaluate and rank a batch of items by calibrated probability (predicate mode) or rubric score (score mode) using the configured Decisions (System 1) model.',
  pack: 'decisions',
  tags: ['decisions', 'ranking', 'triage'],
  readOnly: true,
  input: z.object({
    prompt: z.string().min(1).describe('Criterion used to evaluate every item.'),
    mode: z.enum(['score', 'predicate']).default('score').describe('score ranks by expected numeric score; predicate ranks by true probability.'),
    items: z
      .array(
        z.object({
          id: z.string().min(1),
          content: z.string().min(1),
        }),
      )
      .min(1)
      .max(50),
    legend: z
      .array(z.object({ id: z.string().min(1), label: z.string().min(1), value: z.number() }))
      .min(2)
      .max(12)
      .optional(),
    topK: z.number().int().min(1).max(50).optional(),
  }),
  async execute(input, ctx) {
    if (!ctx.decisions) {
      return {
        error:
          'No Decisions model is configured. Select a Decisions model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'decisions_model_unconfigured',
      };
    }
    const evaluated = await Promise.all(
      input.items.map(async (item) => {
        if (input.mode === 'predicate') {
          const res = await ctx.decisions!.predicate({
            prompt: input.prompt,
            state: item.content,
            signal: ctx.signal,
          });
          return {
            id: item.id,
            score: res.probability,
            value: res.value,
            confidence: res.confidence ?? null,
          };
        }
        const res = await ctx.decisions!.score({
          prompt: input.prompt,
          state: item.content,
          legend: input.legend ?? DEFAULT_LEGEND,
          signal: ctx.signal,
        });
        return {
          id: item.id,
          score: res.expected,
          confidence: res.confidence ?? null,
          probabilities: res.probabilities,
        };
      }),
    );

    evaluated.sort((left, right) => right.score - left.score);
    const ranked = input.topK ? evaluated.slice(0, input.topK) : evaluated;
    return { mode: input.mode, total: evaluated.length, ranked };
  },
});
`,
  },
];
