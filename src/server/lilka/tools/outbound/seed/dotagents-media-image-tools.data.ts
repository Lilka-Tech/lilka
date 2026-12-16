import type { NativeDotAgentsToolSeedSpec } from './dotagents-decisions-tools.data';

export const MEDIA_IMAGE_TOOL_SPECS: readonly NativeDotAgentsToolSeedSpec[] = [
  {
    slug: 'generate_image',
    packSlug: 'media-image',
    description:
      'Generate one or more images from a text prompt using the configured image generation model, saving them into the workspace and displaying them inline.',
    tags: ['media', 'image', 'generation'],
    timeoutMs: 180_000,
    source: `import { readFileSync } from 'node:fs';
import { defineTool, z } from '@dotagents/sdk';

const MAX_INLINE_MODEL_BYTES = 6 * 1024 * 1024;

export default defineTool({
  name: 'generate_image',
  description:
    'Generate one or more images from a text prompt using the configured image generation model, saving them into the workspace and displaying them inline.',
  pack: 'media-image',
  tags: ['media', 'image', 'generation'],
  timeoutMs: 180_000,
  input: z.object({
    prompt: z.string().min(1).describe('Detailed visual description of the image to generate.'),
    n: z.number().int().min(1).max(4).optional().describe('Number of images to generate (1-4).'),
    aspectRatio: z
      .string()
      .regex(/^\\d+:\\d+$/)
      .optional()
      .describe('Optional aspect ratio such as 1:1, 16:9, 9:16, 4:3, 3:2.'),
    size: z
      .string()
      .regex(/^\\d+x\\d+$/)
      .optional()
      .describe('Optional exact pixel size such as 1024x1024 or 1536x1024.'),
    seed: z.number().int().optional().describe('Optional deterministic seed.'),
    outputPath: z.string().optional().describe('Optional workspace-relative or absolute output file path.'),
  }),
  async execute(input, ctx) {
    if (!ctx.image) {
      return {
        error:
          'No Image Generation model is configured. Select an image-generation model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'image_model_unconfigured',
      };
    }
    const result = await ctx.image.generate({
      prompt: input.prompt,
      ...(input.n !== undefined ? { n: input.n } : {}),
      ...(input.aspectRatio ? { aspectRatio: input.aspectRatio as \`\${number}:\${number}\` } : {}),
      ...(input.size ? { size: input.size as \`\${number}x\${number}\` } : {}),
      ...(input.seed !== undefined ? { seed: input.seed } : {}),
      ...(input.outputPath ? { outputPath: input.outputPath } : {}),
      signal: ctx.signal,
    });
    return {
      __lilka_render: 'media',
      kind: 'image',
      model: result.model,
      provider: result.provider,
      prompt: input.prompt,
      ...(result.revisedPrompt ? { revisedPrompt: result.revisedPrompt } : {}),
      items: result.images,
    };
  },
  toModelOutput({ output }) {
    const record = output as {
      error?: string;
      items?: Array<{ path: string; relativePath?: string; mimeType: string; bytes?: number }>;
      model?: string;
      provider?: string;
      revisedPrompt?: string;
    } | null;
    if (!record || record.error || !Array.isArray(record.items) || record.items.length === 0) {
      return { type: 'text', value: JSON.stringify(output ?? null) };
    }
    const parts: Array<Record<string, unknown>> = [
      {
        type: 'text',
        text: JSON.stringify({
          model: record.model,
          provider: record.provider,
          ...(record.revisedPrompt ? { revisedPrompt: record.revisedPrompt } : {}),
          images: record.items.map((item) => ({ path: item.path, relativePath: item.relativePath, mimeType: item.mimeType, bytes: item.bytes })),
        }),
      },
    ];
    for (const item of record.items.slice(0, 4)) {
      if ((item.bytes ?? 0) > MAX_INLINE_MODEL_BYTES) continue;
      try {
        const data = readFileSync(item.path).toString('base64');
        parts.push({ type: 'file-data', data, mediaType: item.mimeType || 'image/png' });
      } catch {
        // Ignore unreadable image preview; metadata text still preserves the file path.
      }
    }
    return { type: 'content', value: parts };
  },
});
`,
  },
  {
    slug: 'edit_image',
    packSlug: 'media-image',
    description: 'Edit, restyle, or inpaint one or more workspace images with a prompt (and optional mask) using the configured image generation model.',
    tags: ['media', 'image', 'editing'],
    timeoutMs: 180_000,
    source: `import { readFileSync } from 'node:fs';
import { defineTool, z } from '@dotagents/sdk';

const MAX_INLINE_MODEL_BYTES = 6 * 1024 * 1024;

export default defineTool({
  name: 'edit_image',
  description:
    'Edit, restyle, or inpaint one or more workspace images with a prompt (and optional mask) using the configured image generation model.',
  pack: 'media-image',
  tags: ['media', 'image', 'editing'],
  timeoutMs: 180_000,
  input: z.object({
    prompt: z.string().min(1).describe('Editing instruction describing the desired transformation.'),
    referenceImages: z.array(z.string().min(1)).min(1).max(4).describe('Workspace paths of source/reference images.'),
    maskPath: z.string().min(1).optional().describe('Optional PNG mask image path for inpainting.'),
    aspectRatio: z
      .string()
      .regex(/^\\d+:\\d+$/)
      .optional(),
    size: z
      .string()
      .regex(/^\\d+x\\d+$/)
      .optional(),
    outputPath: z.string().optional().describe('Optional workspace-relative or absolute output file path.'),
  }),
  async execute(input, ctx) {
    if (!ctx.image) {
      return {
        error:
          'No Image Generation model is configured. Select an image-generation model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'image_model_unconfigured',
      };
    }
    const result = await ctx.image.generate({
      prompt: input.prompt,
      referenceImagePaths: input.referenceImages,
      ...(input.maskPath ? { maskPath: input.maskPath } : {}),
      ...(input.aspectRatio ? { aspectRatio: input.aspectRatio as \`\${number}:\${number}\` } : {}),
      ...(input.size ? { size: input.size as \`\${number}x\${number}\` } : {}),
      ...(input.outputPath ? { outputPath: input.outputPath } : {}),
      signal: ctx.signal,
    });
    return {
      __lilka_render: 'media',
      kind: 'image',
      model: result.model,
      provider: result.provider,
      prompt: input.prompt,
      ...(result.revisedPrompt ? { revisedPrompt: result.revisedPrompt } : {}),
      items: result.images,
    };
  },
  toModelOutput({ output }) {
    const record = output as {
      error?: string;
      items?: Array<{ path: string; relativePath?: string; mimeType: string; bytes?: number }>;
      model?: string;
      provider?: string;
    } | null;
    if (!record || record.error || !Array.isArray(record.items) || record.items.length === 0) {
      return { type: 'text', value: JSON.stringify(output ?? null) };
    }
    const parts: Array<Record<string, unknown>> = [
      {
        type: 'text',
        text: JSON.stringify({
          model: record.model,
          provider: record.provider,
          images: record.items.map((item) => ({ path: item.path, relativePath: item.relativePath, mimeType: item.mimeType, bytes: item.bytes })),
        }),
      },
    ];
    for (const item of record.items.slice(0, 4)) {
      if ((item.bytes ?? 0) > MAX_INLINE_MODEL_BYTES) continue;
      try {
        const data = readFileSync(item.path).toString('base64');
        parts.push({ type: 'file-data', data, mediaType: item.mimeType || 'image/png' });
      } catch {
        // Metadata text still preserves the file path.
      }
    }
    return { type: 'content', value: parts };
  },
});
`,
  },
  {
    slug: 'analyze_image',
    packSlug: 'media-image',
    description:
      'Inspect one or more local workspace images (screenshots, diagrams, photos, OCR) using a vision-capable model (ctx.vision), even when the calling agent runs on a text-only model.',
    tags: ['media', 'image', 'vision', 'ocr'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'analyze_image',
  description:
    'Inspect one or more local workspace images (screenshots, diagrams, photos, OCR) using a vision-capable model (ctx.vision), even when the calling agent runs on a text-only model.',
  pack: 'media-image',
  tags: ['media', 'image', 'vision', 'ocr'],
  readOnly: true,
  input: z.object({
    paths: z.array(z.string().min(1)).min(1).max(8).describe('Workspace or absolute paths of the images to inspect.'),
    question: z.string().min(1).describe('Question, OCR instruction, or visual inspection task.'),
    system: z.string().optional().describe('Optional system instruction for formatting or focus.'),
  }),
  async execute(input, ctx) {
    if (!ctx.vision) {
      return {
        error:
          'No Vision (image-input) model is configured. Select an image-input model in Console › Models › Padrões or run an agent backed by a multimodal model.',
        code: 'vision_model_unconfigured',
      };
    }
    const response = await ctx.vision.generateText({
      ...(input.system ? { system: input.system } : {}),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: input.question },
            ...input.paths.map((path) => ({ type: 'image' as const, path })),
          ],
        },
      ],
      signal: ctx.signal,
    });
    return {
      model: ctx.vision.id,
      provider: ctx.vision.provider,
      paths: input.paths,
      analysis: response.text,
      usage: response.usage ?? null,
    };
  },
});
`,
  },
  {
    slug: 'compare_images',
    packSlug: 'media-image',
    description:
      'Compare two or more workspace images (e.g., before/after UI screenshots, design mockup vs implementation) using ctx.vision and return structured differences.',
    tags: ['media', 'image', 'vision', 'visual-diff'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

const ComparisonSchema = z.object({
  summary: z.string(),
  matchScore: z.number().min(0).max(1),
  differences: z.array(
    z.object({
      area: z.string(),
      severity: z.enum(['low', 'medium', 'high']),
      description: z.string(),
    }),
  ),
});

export default defineTool({
  name: 'compare_images',
  description:
    'Compare two or more workspace images (e.g., before/after UI screenshots, design mockup vs implementation) using ctx.vision and return structured differences.',
  pack: 'media-image',
  tags: ['media', 'image', 'vision', 'visual-diff'],
  readOnly: true,
  input: z.object({
    paths: z.array(z.string().min(1)).min(2).max(6).describe('Two or more image paths in order (e.g. [baseline, candidate]).'),
    criteria: z.string().optional().describe('Specific visual aspects to compare (layout, typography, alignment, colors, copy).'),
  }),
  async execute(input, ctx) {
    if (!ctx.vision) {
      return {
        error:
          'No Vision (image-input) model is configured. Select an image-input model in Console › Models › Padrões or override it in the Models tab of this tool/pack.',
        code: 'vision_model_unconfigured',
      };
    }
    const prompt = [
      'Compare the provided images in order and report meaningful visual differences.',
      input.criteria ? \`Focus criteria: \${input.criteria}\` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const response = await ctx.vision.generateObject({
      schema: ComparisonSchema,
      schemaName: 'ImageComparison',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            ...input.paths.map((path) => ({ type: 'image' as const, path })),
          ],
        },
      ],
      signal: ctx.signal,
    });
    return {
      model: ctx.vision.id,
      provider: ctx.vision.provider,
      paths: input.paths,
      ...response.object,
    };
  },
});
`,
  },
];
