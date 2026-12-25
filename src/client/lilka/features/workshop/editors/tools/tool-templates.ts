export type DotAgentsToolTemplateId =
  | 'decisions'
  | 'image_generate'
  | 'image_vision'
  | 'audio_tts'
  | 'audio_generate'
  | 'video_generate'
  | 'embeddings'
  | 'text';

export interface DotAgentsToolTemplateSpec {
  readonly id: DotAgentsToolTemplateId;
  readonly labelKey: string;
  readonly defaultPack: string;
  readonly defaultSlug: string;
  readonly buildSource: (slug: string, packSlug: string) => string;
}

export const DOTAGENTS_TOOL_TEMPLATES: readonly DotAgentsToolTemplateSpec[] = [
  {
    id: 'decisions',
    labelKey: 'tools.templates.decisions',
    defaultPack: 'decisions',
    defaultSlug: 'evaluate_risk_score',
    buildSource: (slug, pack) => `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: ${JSON.stringify(slug)},
  description: 'Avalia o risco/score calibrado de um item usando o modelo de Decisions configurado.',
  pack: ${JSON.stringify(pack)},
  tags: ['decisions', 'score'],
  readOnly: true,
  input: z.object({
    context: z.string().min(1).describe('Texto ou estado a ser avaliado.'),
    question: z.string().default('Qual o nível de risco desta mudança?'),
  }),
  async execute(input, ctx) {
    if (!ctx.decisions) {
      return { error: 'Nenhum modelo de Decisions configurado. Defina em Console › Models › Padrões ou na aba Modelos desta tool.' };
    }
    return ctx.decisions.score({
      prompt: input.question,
      state: input.context,
      legend: [
        { id: 'low', label: 'Baixo risco', value: 1 },
        { id: 'medium', label: 'Risco moderado', value: 3 },
        { id: 'high', label: 'Alto risco', value: 5 },
      ],
    });
  },
});
`,
  },
  {
    id: 'image_generate',
    labelKey: 'tools.templates.imageGenerate',
    defaultPack: 'media-image',
    defaultSlug: 'create_illustration',
    buildSource: (slug, pack) => `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: ${JSON.stringify(slug)},
  description: 'Gera uma imagem no workspace usando o modelo de geração de imagem configurado.',
  pack: ${JSON.stringify(pack)},
  tags: ['media', 'image'],
  input: z.object({
    prompt: z.string().min(1).describe('Descrição visual detalhada da imagem.'),
    aspectRatio: z.enum(['1:1', '16:9', '9:16', '4:3', '3:4']).optional(),
    outputPath: z.string().optional(),
  }),
  async execute(input, ctx) {
    if (!ctx.image) {
      return { error: 'Nenhum modelo de geração de imagem configurado. Defina em Console › Models › Padrões ou na aba Modelos desta tool.' };
    }
    const result = await ctx.image.generate({
      prompt: input.prompt,
      aspectRatio: input.aspectRatio,
      outputPath: input.outputPath,
    });
    return {
      __lilka_render: 'media',
      kind: 'image',
      model: result.model,
      provider: result.provider,
      prompt: input.prompt,
      items: result.images,
    };
  },
});
`,
  },
  {
    id: 'image_vision',
    labelKey: 'tools.templates.imageVision',
    defaultPack: 'media-image',
    defaultSlug: 'inspect_screenshot',
    buildSource: (slug, pack) => `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: ${JSON.stringify(slug)},
  description: 'Inspeciona uma imagem local usando um modelo com entrada de imagem (ctx.vision).',
  pack: ${JSON.stringify(pack)},
  tags: ['media', 'vision'],
  readOnly: true,
  input: z.object({
    path: z.string().min(1).describe('Caminho da imagem no workspace.'),
    question: z.string().default('Descreva o conteúdo e destaque problemas visuais.'),
  }),
  async execute(input, ctx) {
    if (!ctx.vision) {
      return { error: 'Nenhum modelo com entrada de imagem configurado. Defina em Console › Models › Padrões ou na aba Modelos desta tool.' };
    }
    const result = await ctx.vision.generateText({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: input.question },
            { type: 'image', path: input.path },
          ],
        },
      ],
    });
    return { model: ctx.vision.id, analysis: result.text };
  },
});
`,
  },
  {
    id: 'audio_tts',
    labelKey: 'tools.templates.audioTts',
    defaultPack: 'media-audio',
    defaultSlug: 'narrate_text',
    buildSource: (slug, pack) => `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: ${JSON.stringify(slug)},
  description: 'Converte texto em áudio falado (TTS) usando o modelo de áudio configurado.',
  pack: ${JSON.stringify(pack)},
  tags: ['media', 'audio', 'tts'],
  input: z.object({
    text: z.string().min(1).describe('Texto a ser narrado.'),
    voice: z.string().optional(),
    format: z.enum(['mp3', 'wav', 'opus']).optional(),
    outputPath: z.string().optional(),
  }),
  async execute(input, ctx) {
    if (!ctx.audio) {
      return { error: 'Nenhum modelo de geração de áudio configurado. Defina em Console › Models › Padrões ou na aba Modelos desta tool.' };
    }
    const result = await ctx.audio.generateSpeech({
      text: input.text,
      voice: input.voice,
      format: input.format,
      outputPath: input.outputPath,
    });
    return {
      __lilka_render: 'media',
      kind: 'audio',
      model: result.model,
      provider: result.provider,
      items: [result.audio],
    };
  },
});
`,
  },
  {
    id: 'audio_generate',
    labelKey: 'tools.templates.audioGenerate',
    defaultPack: 'media-audio',
    defaultSlug: 'create_soundscape',
    buildSource: (slug, pack) => `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: ${JSON.stringify(slug)},
  description: 'Gera áudio geral, música ou efeitos sonoros (text-to-audio) usando ctx.audio.',
  pack: ${JSON.stringify(pack)},
  tags: ['media', 'audio', 'text-to-audio'],
  timeoutMs: 240_000,
  input: z.object({
    prompt: z.string().min(1).describe('Descrição detalhada da trilha, efeito sonoro ou ambiente.'),
    durationSeconds: z.number().min(1).max(60).optional(),
    format: z.enum(['wav', 'mp3', 'flac']).optional(),
    outputPath: z.string().optional(),
  }),
  async execute(input, ctx) {
    if (!ctx.audio) {
      return { error: 'Nenhum modelo text-to-audio configurado. Defina em Console › Models › Padrões ou na aba Modelos desta tool.' };
    }
    const result = await ctx.audio.generateAudio({
      prompt: input.prompt,
      durationSeconds: input.durationSeconds,
      format: input.format,
      outputPath: input.outputPath,
    });
    return {
      __lilka_render: 'media',
      kind: 'audio',
      model: result.model,
      provider: result.provider,
      prompt: input.prompt,
      items: [result.audio],
    };
  },
});
`,
  },
  {
    id: 'video_generate',
    labelKey: 'tools.templates.videoGenerate',
    defaultPack: 'media-video',
    defaultSlug: 'create_video_clip',
    buildSource: (slug, pack) => `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: ${JSON.stringify(slug)},
  description: 'Gera um clipe de vídeo a partir de prompt textual ou imagem inicial usando ctx.video.',
  pack: ${JSON.stringify(pack)},
  tags: ['media', 'video'],
  timeoutMs: 420_000,
  input: z.object({
    prompt: z.string().min(1).describe('Descrição da cena e movimento do vídeo.'),
    referenceImagePath: z.string().optional(),
    aspectRatio: z.enum(['16:9', '9:16', '1:1']).optional(),
    durationSeconds: z.number().int().min(1).max(30).optional(),
    outputPath: z.string().optional(),
  }),
  async execute(input, ctx) {
    if (!ctx.video) {
      return { error: 'Nenhum modelo de geração de vídeo configurado. Defina em Console › Models › Padrões ou na aba Modelos desta tool.' };
    }
    const result = await ctx.video.generate({
      prompt: input.prompt,
      referenceImagePath: input.referenceImagePath,
      aspectRatio: input.aspectRatio,
      durationSeconds: input.durationSeconds,
      outputPath: input.outputPath,
    });
    return {
      __lilka_render: 'media',
      kind: 'video',
      model: result.model,
      provider: result.provider,
      prompt: input.prompt,
      items: result.videos,
    };
  },
});
`,
  },
  {
    id: 'embeddings',
    labelKey: 'tools.templates.embeddings',
    defaultPack: 'semantic',
    defaultSlug: 'rank_candidates',
    buildSource: (slug, pack) => `import { defineTool, z } from '@dotagents/sdk';

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  return normA && normB ? dot / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;
}

export default defineTool({
  name: ${JSON.stringify(slug)},
  description: 'Ranqueia textos por similaridade semântica usando ctx.embeddings.',
  pack: ${JSON.stringify(pack)},
  tags: ['semantic', 'embeddings'],
  readOnly: true,
  input: z.object({
    query: z.string().min(1),
    candidates: z.array(z.string().min(1)).min(1),
  }),
  async execute(input, ctx) {
    if (!ctx.embeddings) {
      return { error: 'Nenhum modelo de Embeddings configurado. Defina em Console › Models › Padrões ou na aba Modelos desta tool.' };
    }
    const { vectors, model } = await ctx.embeddings.embed([input.query, ...input.candidates]);
    const [queryVec, ...itemVecs] = vectors;
    const ranked = input.candidates
      .map((text, index) => ({ text, score: Number(cosine(queryVec ?? [], itemVecs[index] ?? []).toFixed(4)) }))
      .sort((left, right) => right.score - left.score);
    return { model, ranked };
  },
});
`,
  },
  {
    id: 'text',
    labelKey: 'tools.templates.text',
    defaultPack: 'custom_tools',
    defaultSlug: 'custom_ai_tool',
    buildSource: (slug, pack) => `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: ${JSON.stringify(slug)},
  description: 'Tool TypeScript executada em sandbox com acesso ao ctx.model.',
  pack: ${JSON.stringify(pack)},
  tags: ['custom'],
  input: z.object({
    input: z.string().min(1),
  }),
  async execute(input, ctx) {
    const res = await ctx.model.generateText({ prompt: input.input });
    return { model: ctx.model.id, text: res.text };
  },
});
`,
  },
];
