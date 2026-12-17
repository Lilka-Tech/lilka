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
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { UUID } from '@/server/shared/types/uuid';
import { modelHasCapability } from '@/shared/models/model-capabilities';
import { RemoteTranscriptionService } from './remote-transcription.service';
import { WhisperModelStore } from './whisper-model-store';

const execFileAsync = promisify(execFile);

export const WHISPER_MODELS = ['tiny', 'base', 'small', 'medium', 'large', 'large-v2', 'large-v3'] as const;
const OUTPUT_FORMATS = ['txt', 'srt', 'vtt', 'tsv', 'json'] as const;

export type WhisperModel = (typeof WHISPER_MODELS)[number];
export type TranscriptionOutputFormat = (typeof OUTPUT_FORMATS)[number];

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

export type AudioTranscriptionResult = {
  sourcePath: string;
  model: string;
  language: string | null;
  transcript: string;
  segments: TranscriptionSegment[];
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
  ) {}

  async transcribeAudio(options: {
    path: string;
    model?: WhisperModel;
    language?: string;
    outputFormat?: TranscriptionOutputFormat;
    projectRoot?: string;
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
          ...remote,
        })),
      };

    const defaults = await this.resolveDefaults(options.model, options.language);
    const model = defaults.model;
    this.assertWhisperModel(model);

    const workDir = await mkdtemp(join(tmpdir(), 'lilka-transcribe-audio-'));
    try {
      const preparedAudioPath = await this.prepareAudioForWhisper(sourcePath, workDir);
      const whisperOutput = await this.runWhisper({
        audioPath: preparedAudioPath,
        workDir,
        model,
        language: defaults.language,
        outputFormat: options.outputFormat ?? 'json',
      });

      return {
        sourcePath,
        model,
        language: whisperOutput.language,
        transcript: whisperOutput.transcript,
        segments: whisperOutput.segments,
        durationSeconds: whisperOutput.durationSeconds,
      };
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async transcribeVideo(options: {
    path: string;
    model?: WhisperModel;
    language?: string;
    mode?: 'audio_only' | 'audio_and_frames';
    maxFrames?: number;
    fps?: number;
    projectRoot?: string;
  }): Promise<VideoTranscriptionResult> {
    const sourcePath = await this.fileValidator.validatePath(options.path, options.projectRoot);
    await this.assertMediaFile(sourcePath);

    const remote = await this.resolveRemote(options.model, options.language);
    const defaults = remote ? { model: 'base' as WhisperModel, language: remote.language } : await this.resolveDefaults(options.model, options.language);
    const model = defaults.model;
    this.assertWhisperModel(model);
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
        const whisperOutput = remote
          ? await this.remoteTranscription!.transcribe({
              path: preparedAudioPath,
              ...remote,
            })
          : await this.runWhisper({
              audioPath: preparedAudioPath,
              workDir,
              model,
              language: defaults.language,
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
        model: remote?.model ?? model,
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

  private async resolveRemote(model?: WhisperModel, language?: string) {
    if (model) return null;
    let settings: UserSettingsEntity | null | undefined;
    try {
      settings = await this.userSettings?.execute();
    } catch {
      throw new Error('Transcription preferences are temporarily unavailable. Retry before choosing a different model.');
    }
    const selected = await this.lookupSelectedCatalogModel(settings?.transcriptionModelId);
    if (!selected || selected.provider.name === ProviderName.WHISPER_LOCAL) return null;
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

  private assertWhisperModel(model: string): asserts model is WhisperModel {
    if (!WHISPER_MODELS.includes(model as WhisperModel)) {
      throw new BadRequestException(`Unsupported Whisper model "${model}". Supported models: ${WHISPER_MODELS.join(', ')}`);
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

  private async resolveDefaults(model?: WhisperModel, language?: string): Promise<{ model: WhisperModel; language?: string }> {
    let settings: UserSettingsEntity | null | undefined;
    try {
      settings = !model || !language?.trim() ? await this.userSettings?.execute() : null;
    } catch {
      throw new Error('Transcription preferences are temporarily unavailable. Retry before choosing a different model.');
    }
    const selected = !model ? await this.lookupSelectedCatalogModel(settings?.transcriptionModelId) : null;
    const configured = model ?? (selected?.provider.name === ProviderName.WHISPER_LOCAL ? selected.name : null) ?? 'base';
    this.assertWhisperModel(configured);
    const requestedLanguage = language?.trim() || settings?.transcriptionLanguage?.trim() || undefined;
    // Whisper accepts language codes/names, not BCP-47 regions such as pt-BR.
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
    return remote ? { ...remote, backend: 'openai-compatible' } : { ...(await this.resolveDefaults()), backend: 'whisper-local' };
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

  private async prepareAudioForWhisper(sourcePath: string, workDir: string): Promise<string> {
    const extension = extname(sourcePath).toLowerCase();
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

  private async runWhisper(options: {
    audioPath: string;
    workDir: string;
    model: WhisperModel;
    language?: string;
    outputFormat: TranscriptionOutputFormat;
  }): Promise<{
    transcript: string;
    segments: TranscriptionSegment[];
    language: string | null;
    durationSeconds: number | null;
  }> {
    const whisperPath = await this.resolveWhisperPath();
    const modelPath = await this.models.requirePath(options.model);
    const args = [options.audioPath, '--model', modelPath, '--output_dir', options.workDir, '--output_format', options.outputFormat, '--verbose', 'False'];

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
        segments?: Array<{ start?: number; end?: number; text?: string }>;
      };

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
