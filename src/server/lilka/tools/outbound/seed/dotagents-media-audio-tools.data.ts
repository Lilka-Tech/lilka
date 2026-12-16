import type { NativeDotAgentsToolSeedSpec } from './dotagents-decisions-tools.data';

export const MEDIA_AUDIO_TOOL_SPECS: readonly NativeDotAgentsToolSeedSpec[] = [
  {
    slug: 'generate_speech',
    packSlug: 'media-audio',
    description:
      'Synthesize spoken audio (TTS) from text using the configured audio generation model, saving the audio file into the workspace with an inline player.',
    tags: ['media', 'audio', 'tts', 'speech'],
    timeoutMs: 180_000,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'generate_speech',
  description:
    'Synthesize spoken audio (TTS) from text using the configured audio generation model, saving the audio file into the workspace with an inline player.',
  pack: 'media-audio',
  tags: ['media', 'audio', 'tts', 'speech'],
  timeoutMs: 180_000,
  input: z.object({
    text: z.string().min(1).describe('Text to synthesize into spoken audio.'),
    voice: z.string().optional().describe('Voice identifier supported by the selected provider (e.g., alloy, coral, sage, Kore).'),
    format: z.enum(['mp3', 'wav', 'opus', 'aac', 'flac']).optional().describe('Desired audio format (default: mp3).'),
    speed: z.number().min(0.25).max(4).optional().describe('Playback speed multiplier (0.25 to 4.0).'),
    instructions: z.string().optional().describe('Style or delivery instructions (e.g., calm, enthusiastic, news anchor).'),
    language: z.string().optional().describe('Optional ISO-639-1 language code (e.g., pt, en, es).'),
    outputPath: z.string().optional().describe('Optional workspace-relative or absolute output file path.'),
  }),
  async execute(input, ctx) {
    if (!ctx.audio) {
      return {
        error:
          'No Audio Generation (TTS) model is configured. Select an audio-generation model in Console › Models › Padrões (or override it in the Models tab of this tool/pack).',
        code: 'audio_model_unconfigured',
      };
    }
    const result = await ctx.audio.generateSpeech({
      text: input.text,
      ...(input.voice ? { voice: input.voice } : {}),
      ...(input.format ? { format: input.format } : {}),
      ...(input.speed !== undefined ? { speed: input.speed } : {}),
      ...(input.instructions ? { instructions: input.instructions } : {}),
      ...(input.language ? { language: input.language } : {}),
      ...(input.outputPath ? { outputPath: input.outputPath } : {}),
      signal: ctx.signal,
    });
    return {
      __lilka_render: 'media',
      kind: 'audio',
      model: result.model,
      provider: result.provider,
      format: result.format,
      items: [result.audio],
    };
  },
});
`,
  },
  {
    slug: 'analyze_audio',
    packSlug: 'media-audio',
    description:
      'Understand an audio file natively using an audio-input multimodal model (ctx.audioInput) for tone, speakers, music, acoustic events, or Q&A beyond literal transcription.',
    tags: ['media', 'audio', 'understanding'],
    readOnly: true,
    source: `import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'analyze_audio',
  description:
    'Understand an audio file natively using an audio-input multimodal model (ctx.audioInput) for tone, speakers, music, acoustic events, or Q&A beyond literal transcription.',
  pack: 'media-audio',
  tags: ['media', 'audio', 'understanding'],
  readOnly: true,
  input: z.object({
    path: z.string().min(1).describe('Workspace or absolute path to the audio file.'),
    question: z.string().min(1).describe('Question or analysis prompt about the audio.'),
    system: z.string().optional(),
  }),
  async execute(input, ctx) {
    if (!ctx.audioInput) {
      return {
        error:
          'No native Audio Input model is configured. Select an audio-input model (such as Gemini 2.5 Flash or GPT-4o Audio) in Console › Models › Padrões, or use transcribe_audio for speech-to-text.',
        code: 'audio_input_model_unconfigured',
      };
    }
    const response = await ctx.audioInput.generateText({
      ...(input.system ? { system: input.system } : {}),
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: input.question },
            { type: 'audio', path: input.path },
          ],
        },
      ],
      signal: ctx.signal,
    });
    return {
      model: ctx.audioInput.id,
      provider: ctx.audioInput.provider,
      path: input.path,
      analysis: response.text,
      usage: response.usage ?? null,
    };
  },
});
`,
  },
];
