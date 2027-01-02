import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import {
  buildTranscriptionError,
  formatTranscriptionPrerequisiteHint,
  type TranscriptionDependency,
} from '@/server/lilka/tools/domain/services/transcription-prerequisites';
import { alignWordsToSpeechSpans, detectWavSpeechSpans } from '@/server/lilka/tools/domain/services/wav-speech-alignment';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { LocalOnnxInferenceContract } from '@/server/shared/contracts/local-onnx-inference.contract';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { UUID } from '@/server/shared/types/uuid';
import { modelHasCapability } from '@/shared/models/model-capabilities';
import { RemoteTranscriptionService } from './remote-transcription.service';
import { WhisperModelStore } from './whisper-model-store';

const execFileAsync = promisify(execFile);

export const WHISPER_MODELS = ['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'] as const;
export const LOCAL_COHERE_MODELS = ['cohere_transcribe_2'] as const;
const OUTPUT_FORMATS = ['txt', 'srt', 'vtt', 'tsv', 'json'] as const;

export type WhisperModel = (typeof WHISPER_MODELS)[number];
export type LocalCohereModel = (typeof LOCAL_COHERE_MODELS)[number];
export type LocalTranscriptionModel = WhisperModel | LocalCohereModel;
export type TranscriptionOutputFormat = (typeof OUTPUT_FORMATS)[number];

const HEX_CLI_CANDIDATES = ['/Applications/Hex.app/Contents/MacOS/hex', 'hex'] as const;

function isLocalCohereModel(model: string): model is LocalCohereModel {
  return LOCAL_COHERE_MODELS.includes(model as LocalCohereModel);
}

export type MediaMetadata = {
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  sizeBytes: number;
};

export type TranscriptionSegment = {
  start: number;
  end: number;
  text: string;
};

export type TranscriptionFrame = {
  timestampSeconds: number;
  type: 'image';
  mimeType: 'image/jpeg';
  data: string;
  fileName: string;
};

export type TranscriptionWord = {
  start: number;
  end: number;
  text: string;
};

export type AudioTranscriptionResult = {
  sourcePath: string;
  model: string;
  language: string | null;
  transcript: string;
  segments: TranscriptionSegment[];
  words?: TranscriptionWord[];
  durationSeconds: number | null;
};

export type VideoTranscriptionResult = {
  sourcePath: string;
  metadata: MediaMetadata;
  model: string;
  language: string | null;
  transcript: string | null;
  segments: TranscriptionSegment[];
  frames: TranscriptionFrame[];
  mode: 'audio_only' | 'audio_and_frames';
};

type ProbeStream = {
  // biome-ignore lint/style/useNamingConvention: external tool/API field name
  codec_type?: string;
  // biome-ignore lint/style/useNamingConvention: external tool/API field name
  codec_name?: string;
  width?: number;
  height?: number;
};

@Injectable()
export class TranscriptionService {
  readonly models = new WhisperModelStore();
  private whisperPathPromise: Promise<string> | null = null;

  constructor(
    private readonly fileValidator: FileValidationService,
    private readonly userSettings?: GetOrCreateDefaultUserSettingsUseCase,
    private readonly remoteTranscription?: RemoteTranscriptionService,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly localOnnx?: LocalOnnxInferenceContract,
  ) {}

  async transcribeAudio(options: {
    path: string;
    model?: LocalTranscriptionModel;
    language?: string;
    outputFormat?: TranscriptionOutputFormat;
    projectRoot?: string;
    wordTimestamps?: boolean;
  }): Promise<AudioTranscriptionResult> {
    const sourcePath = await this.fileValidator.validatePath(options.path, options.projectRoot);
    await this.assertMediaFile(sourcePath);

    const remote = await this.resolveRemote(options.model, options.language);
    const remoteTranscription = this.remoteTranscription;
    if (remote && remoteTranscription)
      return {
        sourcePath,
        model: remote.model,
        ...(await remoteTranscription.transcribe({
          path: sourcePath,
          wordTimestamps: options.wordTimestamps,
          ...remote,
        })),
      };

    const selectedLocal = await this.resolveSelectedLocalBackend(options.model, options.language);
    if (selectedLocal.kind === 'whisper-local') {
      this.assertLocalTranscriptionModel(selectedLocal.model);
    }

    const workDir = await mkdtemp(join(tmpdir(), 'lilka-transcribe-audio-'));
    try {
      const preparedAudioPath = await this.prepareAudioForWhisper(sourcePath, workDir);
      const output =
        selectedLocal.kind === 'local-onnx'
          ? await this.runLocalOnnxTranscribe({ audioPath: preparedAudioPath, model: selectedLocal.model, language: selectedLocal.language })
          : await this.transcribePreparedLocalAudio({
              audioPath: preparedAudioPath,
              workDir,
              model: selectedLocal.model,
              language: selectedLocal.language,
              outputFormat: options.outputFormat ?? 'json',
              wordTimestamps: options.wordTimestamps,
            });

      return {
        sourcePath,
        model: selectedLocal.model,
        language: output.language,
        transcript: output.transcript,
        segments: output.segments,
        ...(output.words && output.words.length > 0 ? { words: output.words } : {}),
        durationSeconds: output.durationSeconds,
      };
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async transcribeVideo(options: {
    path: string;
    model?: LocalTranscriptionModel;
    language?: string;
    mode?: 'audio_only' | 'audio_and_frames';
    maxFrames?: number;
    fps?: number;
    projectRoot?: string;
  }): Promise<VideoTranscriptionResult> {
    const sourcePath = await this.fileValidator.validatePath(options.path, options.projectRoot);
    await this.assertMediaFile(sourcePath);

    const remote = await this.resolveRemote(options.model, options.language);
    const selectedLocal = remote
      ? ({ kind: 'whisper-local', model: 'base' as LocalTranscriptionModel, language: remote.language } as const)
      : await this.resolveSelectedLocalBackend(options.model, options.language);
    if (selectedLocal.kind === 'whisper-local') {
      this.assertLocalTranscriptionModel(selectedLocal.model);
    }
    const mode = options.mode ?? 'audio_and_frames';
    const maxFrames = Math.min(Math.max(options.maxFrames ?? 8, 1), 24);

    const metadata = await this.probeMedia(sourcePath);
    if (!metadata.hasVideo) {
      throw new BadRequestException('The provided file does not contain a video stream. Use transcribe_audio for audio-only files.');
    }

    const workDir = await mkdtemp(join(tmpdir(), 'lilka-transcribe-video-'));
    try {
      let transcript: string | null = null;
      let segments: TranscriptionSegment[] = [];
      let language: string | null = null;

      if (metadata.hasAudio) {
        const preparedAudioPath = await this.extractAudioFromVideo(sourcePath, workDir);
        const whisperOutput =
          remote && this.remoteTranscription
            ? await this.remoteTranscription.transcribe({ path: preparedAudioPath, ...remote })
            : selectedLocal.kind === 'local-onnx'
              ? await this.runLocalOnnxTranscribe({ audioPath: preparedAudioPath, model: selectedLocal.model, language: selectedLocal.language })
              : await this.transcribePreparedLocalAudio({
                  audioPath: preparedAudioPath,
                  workDir,
                  model: selectedLocal.model,
                  language: selectedLocal.language,
                  outputFormat: 'json',
                });
        transcript = whisperOutput.transcript;
        segments = whisperOutput.segments;
        language = whisperOutput.language;
      }

      const frames =
        mode === 'audio_and_frames'
          ? await this.extractVideoFrames({
              sourcePath,
              workDir,
              durationSeconds: metadata.durationSeconds,
              maxFrames,
              fps: options.fps,
            })
          : [];

      return {
        sourcePath,
        metadata,
        model: remote?.model ?? selectedLocal.model,
        language,
        transcript,
        segments,
        frames,
        mode,
      };
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  private transcribePreparedLocalAudio(options: {
    audioPath: string;
    workDir: string;
    model: LocalTranscriptionModel;
    language?: string;
    outputFormat: TranscriptionOutputFormat;
    wordTimestamps?: boolean;
  }) {
    if (isLocalCohereModel(options.model)) {
      return this.runLocalCohereTranscribe({
        audioPath: options.audioPath,
        workDir: options.workDir,
        model: options.model,
        language: options.language,
      });
    }
    return this.runWhisper({
      audioPath: options.audioPath,
      workDir: options.workDir,
      model: options.model,
      language: options.language,
      outputFormat: options.outputFormat,
      wordTimestamps: options.wordTimestamps,
    });
  }

  private async lookupSelectedCatalogModel(modelId?: string | null): Promise<ModelEntity | null> {
    if (!modelId?.trim() || !this.dataSource) return null;
    const model = await this.dataSource
      .getRepository(ModelEntity)
      .findOne({
        where: { id: modelId.trim() as UUID },
        relations: { provider: true },
      })
      .catch(() => null);
    if (!model?.provider || !modelHasCapability(model, 'transcription')) return null;
    return model;
  }

  private async resolveRemote(model?: LocalTranscriptionModel, language?: string) {
    if (model) return null;
    let settings: UserSettingsEntity | null | undefined;
    try {
      settings = await this.userSettings?.execute();
    } catch {
      throw new Error('Transcription preferences are temporarily unavailable. Retry before choosing a different model.');
    }
    const selected = await this.lookupSelectedCatalogModel(settings?.transcriptionModelId);
    if (!selected || selected.provider.name === ProviderName.WHISPER_LOCAL || selected.provider.name === ProviderName.LOCAL_ONNX) return null;
    if (!this.remoteTranscription) throw new BadRequestException('Remote transcription is unavailable.');
    const requestedLanguage = language?.trim() || settings?.transcriptionLanguage?.trim();
    return {
      modelId: selected.id,
      providerId: selected.provider.id,
      credentialId: settings?.transcriptionCredentialId ?? null,
      model: selected.name,
      language: requestedLanguage?.split(/[-_]/)[0],
    };
  }

  private async assertMediaFile(filePath: string): Promise<void> {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      throw new BadRequestException(`Path is not a file: ${filePath}`);
    }
  }

  private assertLocalTranscriptionModel(model: string): asserts model is LocalTranscriptionModel {
    if (!WHISPER_MODELS.includes(model as WhisperModel) && !isLocalCohereModel(model)) {
      throw new BadRequestException(
        `Unsupported local transcription model "${model}". Supported models: ${[...WHISPER_MODELS, ...LOCAL_COHERE_MODELS].join(', ')}`,
      );
    }
  }

  async prerequisites(): Promise<{ ffmpeg: boolean; whisper: boolean }> {
    const [ffmpeg, whisper] = await Promise.all([
      this.runCommand('ffmpeg', 'ffmpeg', ['-version'], {
        timeout: 10_000,
      }).then(
        () => true,
        () => false,
      ),
      this.resolveWhisperPath().then(
        () => true,
        () => false,
      ),
    ]);
    return { ffmpeg, whisper };
  }

  private async resolveSelectedLocalBackend(
    model?: LocalTranscriptionModel,
    language?: string,
  ): Promise<{ kind: 'local-onnx'; model: string; language?: string } | { kind: 'whisper-local'; model: LocalTranscriptionModel; language?: string }> {
    if (model) {
      return { kind: 'whisper-local', ...(await this.resolveDefaults(model, language)) };
    }
    const settings = await this.loadTranscriptionSettings();
    const selected = await this.lookupSelectedCatalogModel(settings?.transcriptionModelId);
    const resolvedLanguage = normalizeIsoLanguage(language, settings?.transcriptionLanguage);
    const languagePatch = resolvedLanguage ? { language: resolvedLanguage } : {};

    if (selected?.provider.name === ProviderName.LOCAL_ONNX) {
      return { kind: 'local-onnx', model: selected.name, ...languagePatch };
    }
    const configured = (selected?.provider.name === ProviderName.WHISPER_LOCAL ? selected.name : null) ?? 'base';
    this.assertLocalTranscriptionModel(configured);
    return { kind: 'whisper-local', model: configured, ...languagePatch };
  }

  private async loadTranscriptionSettings(): Promise<UserSettingsEntity | null | undefined> {
    try {
      return await this.userSettings?.execute();
    } catch {
      throw new Error('Transcription preferences are temporarily unavailable. Retry before choosing a different model.');
    }
  }

  private runLocalOnnxTranscribe(options: {
    audioPath: string;
    model: string;
    language?: string;
  }): Promise<{ transcript: string; segments: TranscriptionSegment[]; words?: TranscriptionWord[]; language: string | null; durationSeconds: number | null }> {
    if (!this.localOnnx) {
      return Promise.reject(new BadRequestException('Local ONNX transcription runtime is unavailable.'));
    }
    return this.localOnnx.transcribeWav(options.model, options.audioPath, options.language);
  }

  private async resolveDefaults(model?: LocalTranscriptionModel, language?: string): Promise<{ model: LocalTranscriptionModel; language?: string }> {
    let settings: UserSettingsEntity | null | undefined;
    try {
      settings = !model || !language?.trim() ? await this.userSettings?.execute() : null;
    } catch {
      throw new Error('Transcription preferences are temporarily unavailable. Retry before choosing a different model.');
    }
    const selected = !model ? await this.lookupSelectedCatalogModel(settings?.transcriptionModelId) : null;
    const configured = model ?? (selected?.provider.name === ProviderName.WHISPER_LOCAL ? selected.name : null) ?? 'base';
    this.assertLocalTranscriptionModel(configured);
    const requestedLanguage = language?.trim() || settings?.transcriptionLanguage?.trim() || undefined;
    // Local engines accept ISO-639 language codes, not BCP-47 regions such as pt-BR.
    const resolvedLanguage =
      requestedLanguage && /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})+$/i.test(requestedLanguage) ? requestedLanguage.split(/[-_]/)[0].toLowerCase() : requestedLanguage;
    return {
      model: configured,
      ...(resolvedLanguage ? { language: resolvedLanguage } : {}),
    };
  }

  async getConfiguration(): Promise<{
    model: string;
    modelId?: string | null;
    language?: string;
    backend?: string;
    providerId?: string | null;
    credentialId?: string | null;
  }> {
    const remote = await this.resolveRemote();
    if (remote) return { ...remote, backend: 'openai-compatible' };
    const local = await this.resolveSelectedLocalBackend();
    return { model: local.model, ...(local.language ? { language: local.language } : {}), backend: local.kind };
  }

  private async resolveWhisperPath(): Promise<string> {
    if (!this.whisperPathPromise) {
      this.whisperPathPromise = this.findExecutable('whisper', [
        'whisper',
        join(homedir(), '.local/bin/whisper'),
        join(homedir(), '.local/pipx/venvs/openai-whisper/bin/whisper'),
      ]).catch((error) => {
        this.whisperPathPromise = null;
        throw error;
      });
    }
    return this.whisperPathPromise;
  }

  private async findExecutable(label: TranscriptionDependency, candidates: string[]): Promise<string> {
    for (const candidate of candidates) {
      try {
        await this.runCommand(label, candidate, label === 'whisper' ? ['--help'] : ['-version'], { timeout: 10_000 });
        return candidate;
      } catch {
        try {
          await access(candidate);
          return candidate;
        } catch {}
      }
    }

    throw new BadRequestException(formatTranscriptionPrerequisiteHint([label]));
  }

  private async runCommand(
    command: TranscriptionDependency | 'ffprobe',
    executable: string,
    args: string[],
    options?: { timeout?: number; maxBuffer?: number },
  ) {
    try {
      return await execFileAsync(executable, args, {
        timeout: options?.timeout ?? 120_000,
        maxBuffer: options?.maxBuffer ?? 4 * 1024 * 1024,
      });
    } catch (error) {
      throw buildTranscriptionError({
        step: `running ${command}`,
        error,
        command,
        likelyMissing: command === 'ffprobe' ? ['ffmpeg'] : command === 'ffmpeg' || command === 'whisper' ? [command] : undefined,
      });
    }
  }

  private async probeMedia(filePath: string): Promise<MediaMetadata> {
    await this.assertFfmpegAvailable();

    const fileStat = await stat(filePath);
    const { stdout } = await this.runCommand('ffprobe', 'ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath], {
      timeout: 30_000,
    });

    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: ProbeStream[];
    };

    const streams = parsed.streams ?? [];
    const videoStream = streams.find((stream) => stream.codec_type === 'video');
    const audioStream = streams.find((stream) => stream.codec_type === 'audio');
    const durationSeconds = parsed.format?.duration ? Number.parseFloat(parsed.format.duration) : null;

    return {
      durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
      width: videoStream?.width ?? null,
      height: videoStream?.height ?? null,
      videoCodec: videoStream?.codec_name ?? null,
      audioCodec: audioStream?.codec_name ?? null,
      hasVideo: Boolean(videoStream),
      hasAudio: Boolean(audioStream),
      sizeBytes: fileStat.size,
    };
  }

  private async assertFfmpegAvailable(): Promise<void> {
    await this.runCommand('ffmpeg', 'ffmpeg', ['-version'], {
      timeout: 10_000,
    });
    await this.runCommand('ffprobe', 'ffprobe', ['-version'], {
      timeout: 10_000,
    });
  }

  private async isReady16kMonoPcmWav(filePath: string): Promise<boolean> {
    try {
      const slice = Buffer.from(await Bun.file(filePath).slice(0, 44).arrayBuffer());
      if (slice.length < 44) return false;
      if (slice.toString('ascii', 0, 4) !== 'RIFF' || slice.toString('ascii', 8, 12) !== 'WAVE') return false;
      const audioFormat = slice.readUInt16LE(20);
      const channels = slice.readUInt16LE(22);
      const sampleRate = slice.readUInt32LE(24);
      const bitsPerSample = slice.readUInt16LE(34);
      return audioFormat === 1 && channels === 1 && sampleRate === 16_000 && bitsPerSample === 16;
    } catch {
      return false;
    }
  }

  private async prepareAudioForWhisper(sourcePath: string, workDir: string): Promise<string> {
    const extension = extname(sourcePath).toLowerCase();
    if (extension === '.wav' && (await this.isReady16kMonoPcmWav(sourcePath))) {
      return sourcePath;
    }
    const directAudioExtensions = new Set(['.wav', '.mp3', '.m4a', '.ogg', '.flac', '.aac', '.opus']);

    if (directAudioExtensions.has(extension)) {
      const wavPath = join(workDir, 'input.wav');
      await this.runCommand(
        'ffmpeg',
        'ffmpeg',
        ['-hide_banner', '-loglevel', 'error', '-y', '-i', sourcePath, '-vn', '-acodec', 'pcm_s16le', '-ar', '16000', '-ac', '1', wavPath],
        { timeout: 120_000 },
      );
      return wavPath;
    }

    return this.extractAudioFromVideo(sourcePath, workDir);
  }

  private async extractAudioFromVideo(sourcePath: string, workDir: string): Promise<string> {
    await this.assertFfmpegAvailable();
    const wavPath = join(workDir, 'audio.wav');
    await this.runCommand(
      'ffmpeg',
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', sourcePath, '-vn', '-acodec', 'pcm_s16le', '-ar', '16000', '-ac', '1', wavPath],
      { timeout: 180_000 },
    );
    return wavPath;
  }

  private async resolveHexCliPath(): Promise<string> {
    for (const candidate of HEX_CLI_CANDIDATES) {
      const exists = await access(candidate).then(
        () => true,
        () => false,
      );
      if (exists) return candidate;
    }
    throw new BadRequestException('Local Cohere Transcribe 2 runtime not found. Install Hex or select another transcription model in Settings.');
  }

  private async runHexCliOnFile(cliPath: string, filePath: string, model: LocalCohereModel, language?: string): Promise<string> {
    const args = ['transcribe', '--model', model, '--json'];
    if (language?.trim()) args.push('--language', language.trim());
    args.push(filePath);
    try {
      const { stdout } = await execFileAsync(cliPath, args, { timeout: 120_000, maxBuffer: 8 * 1024 * 1024 });
      const jsonStart = stdout.indexOf('{');
      if (jsonStart < 0) return stdout.trim();
      const parsed = JSON.parse(stdout.slice(jsonStart)) as { text?: string; code?: string };
      if (parsed.code === 'no-speech') return '';
      return parsed.text?.trim() ?? '';
    } catch (error) {
      const execErr = error as { code?: number | string; stdout?: string; stderr?: string };
      const combined = `${execErr.stdout ?? ''}\n${execErr.stderr ?? ''}`;
      if (execErr.code === 4 || combined.includes('"code": "no-speech"') || combined.includes('"code":"no-speech"')) {
        return '';
      }
      throw error;
    }
  }

  private async probeWavDurationSec(wavPath: string): Promise<number> {
    const info = await stat(wavPath).catch(() => null);
    if (!info || info.size <= 44) return 0;
    // Prepared WAV is always 16 kHz mono PCM16 (32,000 bytes/sec).
    return (info.size - 44) / 32_000;
  }

  private async runLocalCohereTranscribe(options: {
    audioPath: string;
    workDir: string;
    model: LocalCohereModel;
    language?: string;
  }): Promise<{ transcript: string; segments: TranscriptionSegment[]; words: TranscriptionWord[]; language: string | null; durationSeconds: number | null }> {
    const cliPath = await this.resolveHexCliPath();
    const rawWav = await readFile(options.audioPath).catch(() => null);
    const detectedBursts = rawWav ? detectWavSpeechSpans(rawWav, { bridgeSilenceMs: 900, padMs: 120 }) : { durationSec: 0, spans: [] };
    const detectedSubSpans = rawWav ? detectWavSpeechSpans(rawWav, { bridgeSilenceMs: 350, padMs: 80 }) : { durationSec: 0, spans: [] };
    const duration = detectedBursts.durationSec || (await this.probeWavDurationSec(options.audioPath));
    const windowSec = 12;

    if (duration <= 18 && detectedBursts.spans.length <= 1) {
      const text = await this.runHexCliOnFile(cliPath, options.audioPath, options.model, options.language);
      const activeSpans = detectedSubSpans.spans.length > 0 ? detectedSubSpans.spans : detectedBursts.spans;
      const segStart = activeSpans[0]?.start ?? 0;
      const segEnd = activeSpans[activeSpans.length - 1]?.end ?? Math.max(0.5, Number(duration.toFixed(2)));
      const words = text ? alignWordsToSpeechSpans(text, activeSpans, Math.max(0.5, duration)) : [];
      return {
        transcript: text,
        language: options.language ?? null,
        durationSeconds: duration > 0 ? Number(duration.toFixed(2)) : null,
        segments: text ? [{ start: Number(segStart.toFixed(2)), end: Number(segEnd.toFixed(2)), text }] : [],
        words,
      };
    }

    const burstWindows =
      detectedBursts.spans.length >= 2 && detectedBursts.spans.length <= 8
        ? detectedBursts.spans.flatMap((span) => splitSpanIntoWindows(span.start, span.end, windowSec))
        : splitSpanIntoWindows(0, duration, windowSec);

    const segments: TranscriptionSegment[] = [];
    const words: TranscriptionWord[] = [];
    for (let idx = 0; idx < burstWindows.length; idx += 1) {
      const win = burstWindows[idx];
      if (!win) continue;
      const spanLen = Math.max(0.25, win.end - win.start);
      const slicePath = join(options.workDir, `cohere-${idx}-${Math.round(win.start * 1000)}.wav`);
      await this.runCommand(
        'ffmpeg',
        'ffmpeg',
        ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(win.start), '-t', String(spanLen), '-i', options.audioPath, slicePath],
        { timeout: 30_000 },
      );
      const text = await this.runHexCliOnFile(cliPath, slicePath, options.model, options.language);
      if (!text) continue;
      const localSpans = detectedSubSpans.spans
        .filter((s) => s.end > win.start && s.start < win.end)
        .map((s) => ({ start: Math.max(win.start, s.start), end: Math.min(win.end, s.end) }));
      const effectiveSpans = localSpans.length > 0 ? localSpans : [{ start: win.start, end: win.end }];
      const segStart = effectiveSpans[0]?.start ?? win.start;
      const segEnd = effectiveSpans[effectiveSpans.length - 1]?.end ?? win.end;
      segments.push({ start: Number(segStart.toFixed(2)), end: Number(segEnd.toFixed(2)), text });
      words.push(...alignWordsToSpeechSpans(text, effectiveSpans, spanLen));
    }
    return {
      transcript: segments
        .map((s) => s.text)
        .join(' ')
        .trim(),
      language: options.language ?? null,
      durationSeconds: Number(duration.toFixed(2)),
      segments,
      words,
    };
  }

  private async runWhisper(options: {
    audioPath: string;
    workDir: string;
    model: WhisperModel;
    language?: string;
    outputFormat: TranscriptionOutputFormat;
    wordTimestamps?: boolean;
  }): Promise<{
    transcript: string;
    segments: TranscriptionSegment[];
    words?: TranscriptionWord[];
    language: string | null;
    durationSeconds: number | null;
  }> {
    const whisperPath = await this.resolveWhisperPath();
    const modelPath = await this.models.requirePath(options.model);
    const args = [options.audioPath, '--model', modelPath, '--output_dir', options.workDir, '--output_format', options.outputFormat, '--verbose', 'False'];

    if (options.wordTimestamps) {
      args.push('--word_timestamps', 'True');
    }

    if (options.language?.trim()) {
      args.push('--language', options.language.trim());
    }

    try {
      await this.runCommand('whisper', whisperPath, args, {
        timeout: 15 * 60_000,
        maxBuffer: 16 * 1024 * 1024,
      });
    } catch (error) {
      this.whisperPathPromise = null;
      throw error;
    }

    const jsonPath = join(options.workDir, `${basename(options.audioPath, extname(options.audioPath))}.json`);
    try {
      const jsonRaw = await readFile(jsonPath, 'utf-8');
      const parsed = JSON.parse(jsonRaw) as {
        text?: string;
        language?: string;
        segments?: Array<{
          start?: number;
          end?: number;
          text?: string;
          words?: Array<{ start?: number; end?: number; word?: string; text?: string }>;
        }>;
      };

      const words: TranscriptionWord[] = [];
      for (const segment of parsed.segments ?? []) {
        for (const w of segment.words ?? []) {
          const text = (w.word ?? w.text ?? '').trim();
          if (!text) continue;
          const start = typeof w.start === 'number' && Number.isFinite(w.start) ? w.start : (segment.start ?? 0);
          const end = typeof w.end === 'number' && Number.isFinite(w.end) ? w.end : Math.max(start + 0.05, segment.end ?? start + 0.05);
          words.push({ start, end, text });
        }
      }

      return {
        transcript: parsed.text?.trim() ?? '',
        language: parsed.language ?? options.language ?? null,
        durationSeconds: parsed.segments?.at(-1)?.end ?? null,
        segments: (parsed.segments ?? [])
          .map((segment) => ({
            start: segment.start ?? 0,
            end: segment.end ?? 0,
            text: segment.text?.trim() ?? '',
          }))
          .filter((segment) => segment.text.length > 0),
        ...(words.length > 0 ? { words } : {}),
      };
    } catch {
      const txtPath = join(options.workDir, `${basename(options.audioPath, extname(options.audioPath))}.txt`);
      const transcript = (await readFile(txtPath, 'utf-8').catch(() => '')).trim();
      return {
        transcript,
        language: options.language ?? null,
        durationSeconds: null,
        segments: transcript ? [{ start: 0, end: 0, text: transcript }] : [],
      };
    }
  }

  private async extractVideoFrames(options: {
    sourcePath: string;
    workDir: string;
    durationSeconds: number | null;
    maxFrames: number;
    fps?: number;
  }): Promise<TranscriptionFrame[]> {
    await this.assertFfmpegAvailable();

    const framesDir = join(options.workDir, 'frames');
    await mkdir(framesDir, { recursive: true });

    const fps = options.fps ?? this.defaultFrameRate(options.durationSeconds);
    const scaleFilter = 'scale=1280:-2:force_original_aspect_ratio=decrease';
    const outputPattern = join(framesDir, 'frame-%03d.jpg');

    await this.runCommand(
      'ffmpeg',
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        options.sourcePath,
        '-vf',
        `fps=${fps},${scaleFilter}`,
        '-frames:v',
        String(options.maxFrames),
        '-q:v',
        '3',
        outputPattern,
      ],
      { timeout: 180_000 },
    );

    let files = (await readdir(framesDir)).filter((name) => /^frame-\d+\.jpg$/.test(name)).sort();
    if (files.length === 0) {
      await this.runCommand(
        'ffmpeg',
        'ffmpeg',
        ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '0', '-i', options.sourcePath, '-frames:v', '1', '-vf', scaleFilter, '-q:v', '3', outputPattern],
        { timeout: 60_000 },
      );
      files = (await readdir(framesDir)).filter((name) => /^frame-\d+\.jpg$/.test(name)).sort();
    }

    const frames: TranscriptionFrame[] = [];
    for (const [index, fileName] of files.slice(0, options.maxFrames).entries()) {
      const framePath = join(framesDir, fileName);
      const buffer = await readFile(framePath);
      frames.push({
        timestampSeconds: Number((index / fps).toFixed(2)),
        type: 'image',
        mimeType: 'image/jpeg',
        data: buffer.toString('base64'),
        fileName,
      });
    }

    return frames;
  }

  private defaultFrameRate(durationSeconds: number | null): number {
    if (!durationSeconds || durationSeconds <= 30) return 1;
    if (durationSeconds <= 120) return 0.5;
    return 0.25;
  }
}

function normalizeIsoLanguage(override?: string | null, persisted?: string | null): string | undefined {
  const requested = override?.trim() || persisted?.trim() || undefined;
  if (!requested) return undefined;
  return /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})+$/i.test(requested) ? requested.split(/[-_]/)[0].toLowerCase() : requested;
}

function splitSpanIntoWindows(startSec: number, endSec: number, windowSec: number): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  const safeEnd = Math.max(startSec + 0.2, endSec);
  for (let cursor = startSec; cursor < safeEnd; cursor += windowSec) {
    out.push({ start: Number(cursor.toFixed(3)), end: Number(Math.min(safeEnd, cursor + windowSec).toFixed(3)) });
  }
  return out;
}
