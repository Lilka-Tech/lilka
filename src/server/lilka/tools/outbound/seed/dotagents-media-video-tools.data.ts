import type { NativeDotAgentsToolSeedSpec } from './dotagents-decisions-tools.data';

export const MEDIA_VIDEO_TOOL_SPECS: readonly NativeDotAgentsToolSeedSpec[] = [
  {
    slug: 'generate_video',
    packSlug: 'media-video',
    description:
      'Generate a video clip from a text prompt (or image-to-video with referenceImagePath) using the configured video generation model, saving to the workspace with an inline player.',
    tags: ['media', 'video', 'generation'],
    timeoutMs: 420_000,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'generate_video',
  description:
    'Generate a video clip from a text prompt (or image-to-video with referenceImagePath) using the configured video generation model, saving to the workspace with an inline player.',
  pack: 'media-video',
  tags: ['media', 'video', 'generation'],
  timeoutMs: 420_000,
  input: z.object({
    prompt: z.string().min(1).describe('Detailed scene, motion, camera, and lighting description for the video.'),
    referenceImagePath: z.string().optional().describe('Optional workspace image path to animate (image-to-video).'),
    aspectRatio: z
      .string()
      .regex(/^\\d+:\\d+$/)
      .optional()
      .describe('Optional aspect ratio such as 16:9, 9:16, 1:1.'),
    resolution: z
      .string()
      .regex(/^\\d+x\\d+$/)
      .optional()
      .describe('Optional resolution such as 1280x720 or 1920x1080.'),
    durationSeconds: z.number().int().min(1).max(30).optional().describe('Target duration in seconds.'),
    fps: z.number().int().min(1).max(60).optional(),
    seed: z.number().int().optional(),
    outputPath: z.string().optional().describe('Optional workspace-relative or absolute output file path.'),
  }),
  async execute(input, ctx) {
    if (!ctx.video) {
      return {
        error:
          'No Video Generation model is configured. Select a video-generation model (e.g., Google Veo, xAI, Replicate) in Console › Models › Padrões or override it in the Models tab of this tool/pack.',
        code: 'video_model_unconfigured',
      };
    }
    const result = await ctx.video.generate({
      prompt: input.prompt,
      ...(input.referenceImagePath ? { referenceImagePath: input.referenceImagePath } : {}),
      ...(input.aspectRatio ? { aspectRatio: input.aspectRatio as \`\${number}:\${number}\` } : {}),
      ...(input.resolution ? { resolution: input.resolution as \`\${number}x\${number}\` } : {}),
      ...(input.durationSeconds !== undefined ? { durationSeconds: input.durationSeconds } : {}),
      ...(input.fps !== undefined ? { fps: input.fps } : {}),
      ...(input.seed !== undefined ? { seed: input.seed } : {}),
      ...(input.outputPath ? { outputPath: input.outputPath } : {}),
      signal: ctx.signal,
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
    slug: 'analyze_video',
    packSlug: 'media-video',
    description:
      'Analyze a local video file natively using a video-input multimodal model (ctx.videoInput) to understand motion, visuals, and soundtrack together.',
    tags: ['media', 'video', 'understanding'],
    readOnly: true,
    timeoutMs: 180_000,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'analyze_video',
  description:
    'Analyze a local video file natively using a video-input multimodal model (ctx.videoInput) to understand motion, visuals, and soundtrack together.',
  pack: 'media-video',
  tags: ['media', 'video', 'understanding'],
  readOnly: true,
  timeoutMs: 180_000,
  input: z.object({
    path: z.string().min(1).describe('Workspace or absolute path to the video file.'),
    question: z.string().min(1).describe('Question or analysis prompt about the video.'),
    mode: z.enum(['auto', 'native']).default('auto').describe('native requires ctx.videoInput; auto falls back to audio transcription when no video-input model is configured.'),
    system: z.string().optional(),
  }),
  async execute(input, ctx) {
    if (ctx.videoInput) {
      const response = await ctx.videoInput.generateText({
        ...(input.system ? { system: input.system } : {}),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: input.question },
              { type: 'video', path: input.path },
            ],
          },
        ],
        signal: ctx.signal,
      });
      return {
        mode: 'native',
        model: ctx.videoInput.id,
        provider: ctx.videoInput.provider,
        path: input.path,
        analysis: response.text,
        usage: response.usage ?? null,
      };
    }

    if (input.mode === 'auto' && ctx.transcription) {
      const transcript = await ctx.transcription.transcribe({
        path: input.path,
        signal: ctx.signal,
      });
      const summary = await ctx.model.generateText({
        ...(input.system ? { system: input.system } : {}),
        prompt: \`Answer the user question based on this video audio transcript.\\n\\nQuestion: \${input.question}\\n\\nTranscript:\\n\${transcript.transcript}\`,
        signal: ctx.signal,
      });
      return {
        mode: 'transcription_fallback',
        model: ctx.model.id,
        transcriptionModel: transcript.model,
        path: input.path,
        transcript: transcript.transcript,
        analysis: summary.text,
        note: 'No native video-input model was configured; answered from the soundtrack transcript. Configure a video-input model in Console › Models › Padrões or use transcribe_video for frame extraction.',
      };
    }

    return {
      error:
        'No native Video Input model is configured. Select a video-input model (such as Gemini 2.5 Pro/Flash) in Console › Models › Padrões, or use transcribe_video to inspect frames and audio.',
      code: 'video_input_model_unconfigured',
    };
  },
});
`,
  },
];
