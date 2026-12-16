import type { NativeDotAgentsToolSeedSpec } from './dotagents-decisions-tools.data';

export const SEMANTIC_TOOL_SPECS: readonly NativeDotAgentsToolSeedSpec[] = [
  {
    slug: 'embed_text',
    packSlug: 'semantic',
    description: 'Generate dense semantic embedding vectors for one or more texts using the configured Embeddings model (ctx.embeddings).',
    tags: ['semantic', 'embeddings', 'vectors'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'embed_text',
  description:
    'Generate dense semantic embedding vectors for one or more texts using the configured Embeddings model (ctx.embeddings).',
  pack: 'semantic',
  tags: ['semantic', 'embeddings', 'vectors'],
  readOnly: true,
  input: z.object({
    texts: z.array(z.string().min(1)).min(1).max(64).describe('Texts to embed.'),
    includeVectors: z.boolean().default(true).describe('When false, returns only model, count, and vector dimension.'),
  }),
  async execute(input, ctx) {
    if (!ctx.embeddings) {
      return {
        error:
          'No Embeddings model is configured. Select an embeddings model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'embeddings_model_unconfigured',
      };
    }
    const result = await ctx.embeddings.embed(input.texts, { signal: ctx.signal });
    return {
      backend: ctx.embeddings.backend,
      model: result.model,
      count: result.vectors.length,
      dimension: result.dimension,
      ...(input.includeVectors ? { vectors: result.vectors } : {}),
    };
  },
});
`,
  },
  {
    slug: 'semantic_rank',
    packSlug: 'semantic',
    description: 'Rank a list of candidate texts/snippets by cosine similarity against a query using the configured Embeddings model (ctx.embeddings).',
    tags: ['semantic', 'embeddings', 'ranking', 'search'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export default defineTool({
  name: 'semantic_rank',
  description:
    'Rank a list of candidate texts/snippets by cosine similarity against a query using the configured Embeddings model (ctx.embeddings).',
  pack: 'semantic',
  tags: ['semantic', 'embeddings', 'ranking', 'search'],
  readOnly: true,
  input: z.object({
    query: z.string().min(1).describe('Search query or reference text.'),
    candidates: z
      .array(
        z.object({
          id: z.string().min(1),
          text: z.string().min(1),
        }),
      )
      .min(1)
      .max(128),
    topK: z.number().int().min(1).max(128).optional().describe('Optional maximum number of top results to return.'),
  }),
  async execute(input, ctx) {
    if (!ctx.embeddings) {
      return {
        error:
          'No Embeddings model is configured. Select an embeddings model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'embeddings_model_unconfigured',
      };
    }
    const { vectors, model, dimension } = await ctx.embeddings.embed([input.query, ...input.candidates.map((c) => c.text)], {
      signal: ctx.signal,
    });
    const queryVector = vectors[0] ?? [];
    const ranked = input.candidates
      .map((candidate, index) => ({
        id: candidate.id,
        text: candidate.text,
        similarity: Number(cosineSimilarity(queryVector, vectors[index + 1] ?? []).toFixed(6)),
      }))
      .sort((left, right) => right.similarity - left.similarity);

    return {
      model,
      dimension,
      total: ranked.length,
      ranked: input.topK ? ranked.slice(0, input.topK) : ranked,
    };
  },
});
`,
  },
];
