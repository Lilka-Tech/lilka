import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsScriptRunnerService } from '@/server/lilka/tools/application/services/dotagents-script-runner.service';
import { DECISIONS_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-decisions-tools.data';
import { MEDIA_AUDIO_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-media-audio-tools.data';
import { MEDIA_IMAGE_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-media-image-tools.data';
import { MEDIA_VIDEO_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-media-video-tools.data';
import { SEMANTIC_TOOL_SPECS } from '@/server/lilka/tools/outbound/seed/dotagents-semantic-tools.data';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import type { DotAgentsContext } from '@/shared/dotagents-sdk';

describe('official multimodal, decision, and semantic DotAgents tools via sandbox RPC', () => {
  const dirs: string[] = [];

  afterEach(async () => {
    for (const dir of dirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  function buildMockContext(root: string): DotAgentsContext {
    return {
      model: {
        id: 'openai/gpt-4o-mini',
        provider: 'openai',
        generateText: async (req) => ({ text: `text:${req.prompt ?? 'ok'}` }),
        generateObject: async () => ({ object: {} as never }),
      },
      decisions: {
        predicate: async (req) => ({ value: req.state.includes('risk'), probability: req.state.includes('risk') ? 0.91 : 0.12, confidence: 0.88 }),
        choice: async (req) => ({ selectedId: req.options[0]?.id ?? null, abstained: false, confidence: 0.95, probabilities: { [req.options[0]!.id]: 0.95 } }),
        score: async (req) => ({ expected: req.state.includes('good') ? 4.5 : 2.0, confidence: 0.9, probabilities: { High: 0.8 } }),
      },
      embeddings: {
        backend: 'openai-compatible',
        model: 'text-embedding-3-small',
        embed: async (input) => {
          const items = typeof input === 'string' ? [input] : [...input];
          const vectors = items.map((text) => (text.includes('cat') ? [1, 0, 0] : text.includes('dog') ? [0.8, 0.2, 0] : [0, 1, 0]));
          return { vectors, model: 'text-embedding-3-small', dimension: 3 };
        },
      },
      image: {
        id: 'openai/gpt-image-1',
        provider: 'openai',
        generate: async (req) => ({
          images: [
            {
              path: join(root, '.lilka/generated/images/out.png'),
              relativePath: '.lilka/generated/images/out.png',
              fileName: 'out.png',
              mimeType: 'image/png',
              bytes: 128,
            },
          ],
          revisedPrompt: req.prompt,
          model: 'gpt-image-1',
          provider: 'openai',
        }),
      },
      vision: {
        id: 'google/gemini-2.5-flash',
        provider: 'google',
        generateText: async () => ({ text: 'A clear dashboard screenshot' }),
        generateObject: async () => ({
          object: { summary: 'Minor spacing shift', matchScore: 0.92, differences: [] } as never,
        }),
      },
      audio: {
        id: 'openai/gpt-4o-mini-tts',
        provider: 'openai',
        generateSpeech: async () => ({
          audio: {
            path: join(root, '.lilka/generated/audio/speech.mp3'),
            relativePath: '.lilka/generated/audio/speech.mp3',
            fileName: 'speech.mp3',
            mimeType: 'audio/mpeg',
            bytes: 256,
          },
          format: 'mp3',
          model: 'gpt-4o-mini-tts',
          provider: 'openai',
        }),
      },
      audioInput: {
        id: 'google/gemini-2.5-flash',
        provider: 'google',
        generateText: async () => ({ text: 'Calm voice speaking Portuguese' }),
        generateObject: async () => ({ object: {} as never }),
      },
      video: {
        id: 'google/veo-3.0-generate-preview',
        provider: 'google',
        generate: async () => ({
          videos: [
            {
              path: join(root, '.lilka/generated/video/clip.mp4'),
              relativePath: '.lilka/generated/video/clip.mp4',
              fileName: 'clip.mp4',
              mimeType: 'video/mp4',
              bytes: 1024,
              durationSeconds: 5,
            },
          ],
          model: 'veo-3.0-generate-preview',
          provider: 'google',
        }),
      },
      videoInput: {
        id: 'google/gemini-2.5-pro',
        provider: 'google',
        generateText: async () => ({ text: 'A car driving along a coastal road' }),
        generateObject: async () => ({ object: {} as never }),
      },
      transcription: {
        id: 'whisper-local/base',
        provider: 'whisper-local',
        transcribe: async (req) => ({
          sourcePath: req.path,
          transcript: 'Transcribed audio',
          language: 'en',
          durationSeconds: 3,
          segments: [],
          model: 'base',
          provider: 'whisper-local',
        }),
      },
      actor: { kind: 'agent', id: 'agent-1', name: 'tester', depth: 0 },
      workspace: { projectId: 'proj-1', projectRoot: root, agentsRoot: join(root, '.agents'), globalAgentsRoot: root, cwd: root },
      session: { runId: 'run-1', conversationId: 'conv-1', taskId: null, principal: null },
      log: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
      host: {},
    };
  }

  it('executes decisions, image, audio, video, and semantic tools over the 127.0.0.1 sandbox RPC bridge', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-multimodal-tools-'));
    dirs.push(root);
    await new DotAgentsSdkSyncService().syncUserSdk(root);

    const runner = new DotAgentsScriptRunnerService();
    const ctx = buildMockContext(root);

    const runSpec = async (source: string, slug: string, args: Record<string, unknown>) => {
      const filePath = join(root, `${slug}.ts`);
      await writeFile(filePath, source, 'utf8');
      return runner.execute({ modulePath: filePath, args, dotAgentsContext: ctx });
    };

    const scoreSpec = DECISIONS_TOOL_SPECS.find((s) => s.slug === 'decide_score')!;
    const scoreRes = (await runSpec(scoreSpec.source, scoreSpec.slug, {
      prompt: 'Rate quality',
      state: 'very good implementation',
      legend: [
        { id: 'low', label: 'Low', value: 1 },
        { id: 'high', label: 'High', value: 5 },
      ],
    })) as { expected: number };
    expect(scoreRes.expected).toBe(4.5);

    const rankSpec = SEMANTIC_TOOL_SPECS.find((s) => s.slug === 'semantic_rank')!;
    const rankRes = (await runSpec(rankSpec.source, rankSpec.slug, {
      query: 'cat',
      candidates: [
        { id: 'c1', text: 'database schema' },
        { id: 'c2', text: 'fluffy cat' },
        { id: 'c3', text: 'friendly dog' },
      ],
      topK: 2,
    })) as { ranked: Array<{ id: string; similarity: number }> };
    expect(rankRes.ranked.map((r) => r.id)).toEqual(['c2', 'c3']);
    expect(rankRes.ranked[0]!.similarity).toBeGreaterThan(rankRes.ranked[1]!.similarity);

    const genImgSpec = MEDIA_IMAGE_TOOL_SPECS.find((s) => s.slug === 'generate_image')!;
    const imgRes = (await runSpec(genImgSpec.source, genImgSpec.slug, {
      prompt: 'Minimalist studio logo',
      aspectRatio: '1:1',
    })) as { __lilka_render: string; kind: string; items: Array<{ fileName: string }> };
    expect(imgRes.__lilka_render).toBe('media');
    expect(imgRes.kind).toBe('image');
    expect(imgRes.items[0]?.fileName).toBe('out.png');

    const ttsSpec = MEDIA_AUDIO_TOOL_SPECS.find((s) => s.slug === 'generate_speech')!;
    const ttsRes = (await runSpec(ttsSpec.source, ttsSpec.slug, {
      text: 'Welcome to Lilka',
      voice: 'alloy',
    })) as { __lilka_render: string; kind: string; items: Array<{ fileName: string }> };
    expect(ttsRes.__lilka_render).toBe('media');
    expect(ttsRes.kind).toBe('audio');
    expect(ttsRes.items[0]?.fileName).toBe('speech.mp3');

    const videoSpec = MEDIA_VIDEO_TOOL_SPECS.find((s) => s.slug === 'generate_video')!;
    const videoRes = (await runSpec(videoSpec.source, videoSpec.slug, {
      prompt: 'Drone pan over ocean cliffs',
      durationSeconds: 5,
    })) as { __lilka_render: string; kind: string; items: Array<{ fileName: string }> };
    expect(videoRes.__lilka_render).toBe('media');
    expect(videoRes.kind).toBe('video');
    expect(videoRes.items[0]?.fileName).toBe('clip.mp4');

    const visionSpec = MEDIA_IMAGE_TOOL_SPECS.find((s) => s.slug === 'analyze_image')!;
    const visionRes = (await runSpec(visionSpec.source, visionSpec.slug, {
      paths: ['screen.png'],
      question: 'What is shown?',
    })) as { analysis: string; model: string };
    expect(visionRes.analysis).toBe('A clear dashboard screenshot');
    expect(visionRes.model).toBe('google/gemini-2.5-flash');
  });
});
