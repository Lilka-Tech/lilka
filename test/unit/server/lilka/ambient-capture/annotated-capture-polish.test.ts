import { afterEach, describe, expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { AnnotatedCaptureService } from '@/server/lilka/ambient-capture/application/services/annotated-capture.service';
import { DEFAULT_AMBIENT_CAPTURE_CONFIG } from '@/shared/models/ambient-capture.schema';

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

async function createSampleVideoAndAudio(workDir: string): Promise<{ videoPath: string; audioPath: string }> {
  const videoPath = join(workDir, 'src.mp4');
  const audioPath = join(workDir, 'src.wav');
  await execFileAsync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x1e293b:s=320x180:d=2:r=15',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      videoPath,
    ],
    { timeout: 20_000 },
  );
  await execFileAsync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2',
      '-acodec',
      'pcm_s16le',
      '-ar',
      '16000',
      '-ac',
      '1',
      audioPath,
    ],
    { timeout: 20_000 },
  );
  return { videoPath, audioPath };
}

describe('AnnotatedCaptureService polish (audio muxing & zero staging leftovers)', () => {
  it('muxes audio.wav into recording.mp4 while keeping audio.wav and leaves zero hidden staging dirs in bundlePath', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'lilka-annotate-polish-test-'));
    tempDirs.push(workDir);
    const prevAgentsHome = process.env.LILKA_AGENTS_HOME;
    process.env.LILKA_AGENTS_HOME = join(workDir, 'agents-home');

    try {
      const { videoPath, audioPath } = await createSampleVideoAndAudio(workDir);
      const fakePngBase64 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64').toString(
        'base64',
      );

      const savedCaptures: Array<Record<string, unknown>> = [];
      const service = new AnnotatedCaptureService(
        {
          saveCapture: async (data: Record<string, unknown>) => {
            const record = { id: 'cap-polish-1', createdAt: new Date(), updatedAt: new Date(), ...data };
            savedCaptures.push(record);
            return record;
          },
        } as never,
        {
          getConfig: async () => ({
            ...DEFAULT_AMBIENT_CAPTURE_CONFIG,
            copyPromptAfterAnnotate: false,
            autoRunImageInput: true,
            autoRunVideoInput: true,
          }),
          getTranscriptionLanguage: async () => 'pt',
        } as never,
        {
          transcribeAudio: async () => ({
            transcript: 'Teste de captura com áudio',
            language: 'pt',
            segments: [{ start: 0.4, end: 1.6, text: 'Teste de captura com áudio' }],
            words: [
              { start: 0.4, end: 0.7, text: 'Teste' },
              { start: 0.7, end: 0.9, text: 'de' },
              { start: 0.9, end: 1.2, text: 'captura' },
              { start: 1.2, end: 1.35, text: 'com' },
              { start: 1.35, end: 1.6, text: 'áudio' },
            ],
            durationSeconds: 2,
          }),
        } as never,
        {
          clean: async ({ text }: { text: string }) => ({ text, profile: 'deterministic', model: null }),
        } as never,
        {
          resolveGlobalTextClient: async () => ({
            providerName: 'openrouter',
            modelName: 'test-vision',
            client: {
              generateText: async () => ({ text: 'Resumo visual ok' }),
            },
          }),
        } as never,
        { emit: () => undefined } as never,
      );

      const res = await service.finalizeCapture({
        appName: 'Zed',
        durationMs: 2000,
        videoPath,
        audioPath,
        candidateFrames: [{ tMs: 500, pngBase64: fakePngBase64, event: 'start' }],
        backgroundAnalyses: false,
      });

      const bundlePath = res.capture.bundlePath;
      const entries = await readdir(bundlePath);
      expect(entries).toContain('recording.mp4');
      expect(entries).toContain('audio.wav');
      expect(entries).toContain('annotation.json');
      // ZERO leftover temporary staging directories inside the user's capture bundle!
      expect(entries.filter((name) => name.startsWith('.'))).toEqual([]);

      // Verify recording.mp4 now contains BOTH video (h264) AND audio (aac) streams.
      const { stdout } = await execFileAsync(
        'ffprobe',
        ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'json', join(bundlePath, 'recording.mp4')],
        { timeout: 15_000 },
      );
      const parsed = JSON.parse(stdout) as { streams?: Array<{ codec_type?: string; codec_name?: string }> };
      const streamTypes = (parsed.streams ?? []).map((s) => s.codec_type);
      expect(streamTypes).toContain('video');
      expect(streamTypes).toContain('audio');

      // Verify manifest keeps exact speech-aligned words.
      const manifest = JSON.parse(await readFile(join(bundlePath, 'annotation.json'), 'utf8')) as {
        transcript: { words: Array<{ start: number; end: number; text: string }> };
      };
      expect(manifest.transcript.words[0]?.start).toBeCloseTo(0.4, 1);
      expect(manifest.transcript.words.at(-1)?.end).toBeCloseTo(1.6, 1);
      expect(savedCaptures).toHaveLength(1);
    } finally {
      if (prevAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
      else process.env.LILKA_AGENTS_HOME = prevAgentsHome;
    }
  }, 30_000);
});
