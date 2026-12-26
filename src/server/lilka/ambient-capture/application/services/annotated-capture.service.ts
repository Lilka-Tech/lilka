import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { access, chmod, cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DotAgentsRuntimeContextFactory } from '@/server/lilka/models/application/services/dotagents-runtime-context.factory';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { TranscriptionService, type TranscriptionWord, type WhisperModel } from '@/server/lilka/tools/application/services/transcription.service';
import {
  type AnnotatedKeyframeSummary,
  type AnnotatedMarkSummary,
  alignWordsToKeyframes,
  buildCaptureSummaryMarkdown,
  buildClipboardHandoffPrompt,
  type CaptureSummaryInput,
} from '../../domain/annotate/clipboard-prompt.builder';
import type { AnnotatedCaptureEntity } from '../../domain/entities/annotated-capture.entity';
import { resolveGlobalCapturesRoot, resolveProjectAgentsRoot } from '../../domain/meetings/meeting-prompt.builder';
import { AmbientCaptureRepository } from '../../domain/repositories/ambient-capture.repository';
import { loadAmbientNativeAddon, type NativeProcessVisualsResponse } from '../../outbound/ambient-native.loader';
import { AmbientEventsService } from './ambient-events.service';
import { AmbientSettingsService } from './ambient-settings.service';
import { TranscriptCleanupService } from './transcript-cleanup.service';

const execFileAsync = promisify(execFile);

function pathExists(target: string): Promise<boolean> {
  return access(target).then(
    () => true,
    () => false,
  );
}

async function moveDirectorySafe(src: string, dest: string): Promise<void> {
  if (resolve(src) === resolve(dest)) return;
  await mkdir(resolve(dest, '..'), { recursive: true, mode: 0o700 });
  try {
    await rename(src, dest);
  } catch {
    await cp(src, dest, { recursive: true });
    await rm(src, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function moveFileSafe(src: string, dest: string): Promise<void> {
  if (resolve(src) === resolve(dest)) return;
  try {
    await rename(src, dest);
  } catch {
    const bytes = await readFile(src);
    await writeFile(dest, bytes, { mode: 0o600 });
    await rm(src, { force: true }).catch(() => undefined);
  }
}

async function muxAudioTrackIntoMp4(videoFile: string, audioFile: string): Promise<void> {
  const workDir = await mkdtemp(join(tmpdir(), 'lilka-capture-mux-'));
  const muxedPath = join(workDir, 'recording-muxed.mp4');
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        videoFile,
        '-i',
        audioFile,
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        muxedPath,
      ],
      { timeout: 45_000 },
    );
    const info = await stat(muxedPath).catch(() => null);
    if (info && info.size > 0) {
      await moveFileSafe(muxedPath, videoFile);
    }
  } catch {
    // Best-effort: preserve original video-only MP4 if ffmpeg is unavailable.
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function persistIncomingMedia(destPath: string, base64?: string | null, sourcePath?: string | null): Promise<boolean> {
  if (base64) {
    await writeFile(destPath, Buffer.from(base64, 'base64'), { mode: 0o600 });
    return true;
  }
  if (sourcePath && (await pathExists(sourcePath))) {
    await rename(sourcePath, destPath).catch(async () => {
      const bytes = await Bun.file(sourcePath).arrayBuffer();
      await writeFile(destPath, Buffer.from(bytes), { mode: 0o600 });
    });
    return true;
  }
  return false;
}

export interface CaptureStrokePayload {
  t0Ms: number;
  t1Ms: number;
  tool: string;
  color: [number, number, number];
  width: number;
  fw?: number;
  fh?: number;
  points: [number, number][];
}

export interface CaptureClickPayload {
  tMs: number;
  x: number;
  y: number;
  button: number;
}

export interface CaptureFlagPayload {
  tMs: number;
  note?: string | null;
}

export interface CaptureCandidateFramePayload {
  tMs: number;
  pngBase64: string;
  event?: string;
}

export interface FinalizeAnnotatedCaptureInput {
  title?: string | null;
  appName?: string | null;
  windowTitle?: string | null;
  durationMs: number;
  videoBase64?: string | null;
  audioBase64?: string | null;
  videoPath?: string | null;
  audioPath?: string | null;
  strokes?: CaptureStrokePayload[];
  clicks?: CaptureClickPayload[];
  flags?: CaptureFlagPayload[];
  candidateFrames?: CaptureCandidateFramePayload[];
  /** When true, persists & completes immediately and runs slow imageInput/videoInput AI analyses asynchronously. */
  backgroundAnalyses?: boolean;
}

export interface FinalizeAnnotatedCaptureResult {
  capture: AnnotatedCaptureEntity;
  copiedToClipboard: boolean;
  clipboardPrompt: string;
  keyframes: AnnotatedKeyframeSummary[];
}

export interface AssignCaptureProjectResult {
  capture: AnnotatedCaptureEntity;
  projectId: string | null;
  bundlePath: string;
  clipboardPrompt: string;
  copiedToClipboard: boolean;
}

export function resolveAmbientCapturesRoot(): string {
  return resolveGlobalCapturesRoot();
}

function expandSegmentsToWords(segments: readonly { start: number; end: number; text: string }[]): TranscriptionWord[] {
  const words: TranscriptionWord[] = [];
  for (const seg of segments) {
    const tokens = seg.text.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const span = Math.max(0.05, seg.end - seg.start);
    const step = span / tokens.length;
    for (let i = 0; i < tokens.length; i += 1) {
      const text = tokens[i];
      if (!text) continue;
      words.push({ start: seg.start + i * step, end: seg.start + (i + 1) * step, text });
    }
  }
  return words;
}

function resolveTranscriptWords(result: { words?: TranscriptionWord[]; segments?: Array<{ start: number; end: number; text: string }> }): TranscriptionWord[] {
  if (result.words && result.words.length > 0) return result.words;
  return result.segments ? expandSegmentsToWords(result.segments) : [];
}

function buildNativeVisualsPayload(
  bundlePath: string,
  candidateFiles: Array<{ tMs: number; path: string; reasonHint?: string }>,
  input: FinalizeAnnotatedCaptureInput,
  words: TranscriptionWord[],
) {
  return {
    outputDir: bundlePath,
    durationMs: Math.max(1000, Math.round(input.durationMs)),
    maxKeyframes: 16,
    candidates: candidateFiles.map((c) => ({ tMs: Math.max(0, Math.round(c.tMs)), path: c.path, reasonHint: c.reasonHint ?? null })),
    strokes: (input.strokes ?? []).map((s) => ({
      t0: Math.max(0, Math.round(s.t0Ms)),
      t1: Math.max(0, Math.round(s.t1Ms)),
      fw: Math.max(1, Math.round(s.fw ?? 1920)),
      fh: Math.max(1, Math.round(s.fh ?? 1080)),
      points: s.points,
      color: [s.color[0] ?? 255, s.color[1] ?? 69, s.color[2] ?? 58, 255],
    })),
    clicks: (input.clicks ?? []).map((c) => ({ tMs: Math.max(0, Math.round(c.tMs)), xNorm: c.x, yNorm: c.y, label: null })),
    flags: (input.flags ?? []).map((f) => Math.max(0, Math.round(f.tMs))),
    words: words.map((w) => ({ t0: Math.max(0, Math.round(w.start * 1000)), t1: Math.max(0, Math.round(w.end * 1000)), text: w.text })),
  };
}

@Injectable()
export class AnnotatedCaptureService {
  constructor(
    private readonly repository: AmbientCaptureRepository,
    private readonly settings: AmbientSettingsService,
    private readonly transcription: TranscriptionService,
    private readonly cleanup: TranscriptCleanupService,
    private readonly contextFactory: DotAgentsRuntimeContextFactory,
    private readonly events: AmbientEventsService,
    @Optional() private readonly projectRepository?: ProjectRepository,
  ) {}

  async finalizeCapture(input: FinalizeAnnotatedCaptureInput): Promise<FinalizeAnnotatedCaptureResult> {
    this.events.emit({ type: 'ambient.state', state: 'processing', detail: { kind: 'annotate' } });
    try {
      return await this.runFinalizeCapture(input);
    } catch (error) {
      this.events.emit({
        type: 'ambient.state',
        state: 'error_toast',
        detail: { message: error instanceof Error ? error.message : 'Erro ao processar captura anotada.' },
      });
      throw error;
    }
  }

  private resolveInitialAnalyses(
    deferAnalyses: boolean,
    bundlePath: string,
    videoFile: string,
    hasVideo: boolean,
    alignedKeyframes: AnnotatedKeyframeSummary[],
    transcriptText: string,
    config: { autoRunImageInput: boolean; autoRunVideoInput: boolean },
  ): Promise<{ imageAnalysis: string | null; videoAnalysis: string | null }> {
    if (deferAnalyses) return Promise.resolve({ imageAnalysis: null, videoAnalysis: null });
    return this.runAutoAnalyses(bundlePath, videoFile, hasVideo, alignedKeyframes, transcriptText, config);
  }

  private async runFinalizeCapture(input: FinalizeAnnotatedCaptureInput): Promise<FinalizeAnnotatedCaptureResult> {
    const { slug, bundlePath } = await this.createPrivateBundleDir();
    const { videoFile, videoFilename, audioFile, hasVideo, hasAudio } = await this.stageBundleMedia(bundlePath, input);
    const stagingFramesDir = await mkdtemp(join(tmpdir(), 'lilka-capture-frames-'));
    let candidateFiles: Array<{ tMs: number; path: string; reasonHint?: string }> = [];
    let transcriptionResult: { transcript: string; language: string | null; words: TranscriptionWord[] };
    let cleaned: Awaited<ReturnType<TranscriptCleanupService['clean']>>;
    let config: Awaited<ReturnType<AmbientSettingsService['getConfig']>>;
    let visuals: NativeProcessVisualsResponse;
    try {
      candidateFiles = await this.stageCandidateFrames(stagingFramesDir, input.candidateFrames, hasVideo ? videoFile : null, input.durationMs);

      let language: string | null;
      [config, language] = await Promise.all([this.settings.getConfig(), this.settings.getTranscriptionLanguage()]);
      const audioSource = hasAudio ? audioFile : hasVideo ? videoFile : null;
      transcriptionResult = await this.transcribeBundleAudio(audioSource, language);
      cleaned = await this.cleanup.clean({
        text: transcriptionResult.transcript,
        config,
        language: transcriptionResult.language ?? language,
        budget: 'batch',
      });

      visuals = this.processVisualsNative(bundlePath, candidateFiles, input, transcriptionResult.words);
    } finally {
      await rm(stagingFramesDir, { recursive: true, force: true }).catch(() => undefined);
    }

    const alignedKeyframes = alignWordsToKeyframes(visuals.keyframes, transcriptionResult.words);
    const deferAnalyses = input.backgroundAnalyses === true;
    const { imageAnalysis, videoAnalysis } = await this.resolveInitialAnalyses(
      deferAnalyses,
      bundlePath,
      videoFile,
      hasVideo,
      alignedKeyframes,
      cleaned.text,
      config,
    );
    const summaryInput = buildCaptureSummaryInput({
      slug,
      bundlePath,
      input,
      transcriptText: cleaned.text,
      keyframes: alignedKeyframes,
      marks: visuals.marks,
      hasContactSheet: Boolean(visuals.contactSheet),
      hasVideo,
      videoFilename,
      hasAudio,
      imageAnalysis,
      videoAnalysis,
      customTemplate: config.clipboardPromptTemplate,
    });
    const summaryMarkdown = buildCaptureSummaryMarkdown(summaryInput);
    const clipboardPrompt = buildClipboardHandoffPrompt(summaryInput);

    await this.writeBundleArtifacts(bundlePath, {
      summaryInput,
      summaryMarkdown,
      rawTranscript: transcriptionResult.transcript,
      cleanupProfile: cleaned.profile,
      cleanupModel: cleaned.model,
      words: transcriptionResult.words,
      visuals,
    });

    const copiedToClipboard = config.copyPromptAfterAnnotate ? copyTextNatively(clipboardPrompt) : false;
    const capture = await this.persistCaptureRecord(summaryInput, summaryMarkdown, clipboardPrompt, visuals.marks.length);
    this.emitCaptureCompleted(capture, clipboardPrompt, copiedToClipboard);
    this.maybeScheduleBackgroundAnalyses(deferAnalyses, {
      captureId: capture.id,
      videoFilename,
      hasVideo,
      alignedKeyframes,
      transcriptText: cleaned.text,
      config,
    });
    return { capture, copiedToClipboard, clipboardPrompt, keyframes: alignedKeyframes };
  }

  private maybeScheduleBackgroundAnalyses(
    deferAnalyses: boolean,
    params: {
      captureId: string;
      videoFilename: string;
      hasVideo: boolean;
      alignedKeyframes: AnnotatedKeyframeSummary[];
      transcriptText: string;
      config: { autoRunImageInput: boolean; autoRunVideoInput: boolean };
    },
  ): void {
    if (!deferAnalyses || (!params.config.autoRunImageInput && !params.config.autoRunVideoInput)) return;
    void this.runBackgroundAnalysesOnce(params);
  }

  private async persistBackgroundAnalysisOutputs(latest: AnnotatedCaptureEntity, imageAnalysis: string | null, videoAnalysis: string | null): Promise<void> {
    if (imageAnalysis) await writeFile(join(latest.bundlePath, 'image-analysis.md'), `${imageAnalysis}\n`, { mode: 0o600 }).catch(() => undefined);
    if (videoAnalysis) await writeFile(join(latest.bundlePath, 'video-analysis.md'), `${videoAnalysis}\n`, { mode: 0o600 }).catch(() => undefined);
    const nextImage = imageAnalysis ?? latest.imageAnalysis;
    const nextVideo = videoAnalysis ?? latest.videoAnalysis;
    await this.repository.saveCapture({ ...latest, imageAnalysis: nextImage, videoAnalysis: nextVideo });
    this.events.emit({ type: 'capture.updated', id: latest.id, hasImageAnalysis: Boolean(nextImage), hasVideoAnalysis: Boolean(nextVideo) });
  }

  private async runBackgroundAnalysesOnce(params: {
    captureId: string;
    videoFilename: string;
    hasVideo: boolean;
    alignedKeyframes: AnnotatedKeyframeSummary[];
    transcriptText: string;
    config: { autoRunImageInput: boolean; autoRunVideoInput: boolean };
  }): Promise<void> {
    try {
      const current = await this.repository.findCaptureById(params.captureId);
      if (!current) return;
      const videoFile = join(current.bundlePath, params.videoFilename);
      const { imageAnalysis, videoAnalysis } = await this.runAutoAnalyses(
        current.bundlePath,
        videoFile,
        params.hasVideo,
        params.alignedKeyframes,
        params.transcriptText,
        params.config,
      );
      if (!imageAnalysis && !videoAnalysis) return;
      const latest = await this.repository.findCaptureById(params.captureId);
      if (latest) await this.persistBackgroundAnalysisOutputs(latest, imageAnalysis, videoAnalysis);
    } catch {
      // Background analyses are best-effort and never block or break a saved capture.
    }
  }

  async assignCaptureProject(captureId: string, projectId: string | null): Promise<AssignCaptureProjectResult> {
    const capture = await this.repository.findCaptureById(captureId);
    if (!capture) throw new NotFoundException('Captura não encontrada.');

    if (!projectId?.trim()) {
      const copied = copyTextNatively(capture.clipboardPrompt);
      this.events.emit({ type: 'ambient.state', state: 'idle' });
      return { capture, projectId: null, bundlePath: capture.bundlePath, clipboardPrompt: capture.clipboardPrompt, copiedToClipboard: copied };
    }

    const project = await this.projectRepository?.findById(projectId);
    if (!project) throw new NotFoundException('Projeto selecionado não encontrado.');
    const agentsRoot = resolveProjectAgentsRoot(project);
    const targetDir = join(agentsRoot ?? resolveAmbientCapturesRoot(), 'captures', basename(capture.bundlePath));
    await moveDirectorySafe(capture.bundlePath, targetDir);

    const updated = await this.refreshMovedBundleMetadata(capture, targetDir);
    const copiedToClipboard = copyTextNatively(updated.clipboardPrompt);
    this.events.emit({
      type: 'ambient.state',
      state: 'result_toast',
      detail: { id: updated.id, title: updated.title, copiedToClipboard, keyframeCount: updated.keyframeCount, projectName: project.name },
    });
    return { capture: updated, projectId: project.id, bundlePath: targetDir, clipboardPrompt: updated.clipboardPrompt, copiedToClipboard };
  }

  private async refreshMovedBundleMetadata(capture: AnnotatedCaptureEntity, newBundlePath: string): Promise<AnnotatedCaptureEntity> {
    const oldPath = capture.bundlePath;
    const nextPrompt = capture.clipboardPrompt.replaceAll(oldPath, newBundlePath);
    const nextSummary = capture.summaryMarkdown.replaceAll(oldPath, newBundlePath);
    await writeFile(join(newBundlePath, 'summary.md'), nextSummary, { mode: 0o600 }).catch(() => undefined);
    const manifestPath = join(newBundlePath, 'annotation.json');
    const rawManifest = await readFile(manifestPath, 'utf8').catch(() => null);
    if (rawManifest) {
      await writeFile(manifestPath, rawManifest.replaceAll(oldPath, newBundlePath), { mode: 0o600 }).catch(() => undefined);
    }
    return this.repository.saveCapture({
      ...capture,
      bundlePath: newBundlePath,
      summaryMarkdown: nextSummary,
      clipboardPrompt: nextPrompt,
    });
  }

  private async stageBundleMedia(
    bundlePath: string,
    input: FinalizeAnnotatedCaptureInput,
  ): Promise<{ videoFile: string; videoFilename: string; audioFile: string; hasVideo: boolean; hasAudio: boolean }> {
    const videoFilename = input.videoPath?.toLowerCase().endsWith('.mp4') ? 'recording.mp4' : 'recording.webm';
    const videoFile = join(bundlePath, videoFilename);
    const audioFile = join(bundlePath, 'audio.wav');
    const [hasVideo, hasAudio] = await Promise.all([
      persistIncomingMedia(videoFile, input.videoBase64, input.videoPath),
      persistIncomingMedia(audioFile, input.audioBase64, input.audioPath),
    ]);
    if (hasVideo && hasAudio && videoFilename === 'recording.mp4') {
      await muxAudioTrackIntoMp4(videoFile, audioFile);
    }
    return { videoFile, videoFilename, audioFile, hasVideo, hasAudio };
  }

  private async runAutoAnalyses(
    bundlePath: string,
    videoFile: string,
    hasVideo: boolean,
    keyframes: readonly AnnotatedKeyframeSummary[],
    transcriptText: string,
    config: { autoRunImageInput: boolean; autoRunVideoInput: boolean },
  ): Promise<{ imageAnalysis: string | null; videoAnalysis: string | null }> {
    const imageAnalysis = config.autoRunImageInput ? await this.runAutoImageInputAnalysis(bundlePath, keyframes, transcriptText) : null;
    const videoAnalysis = config.autoRunVideoInput && hasVideo ? await this.runAutoVideoInputAnalysis(bundlePath, videoFile, transcriptText) : null;
    return { imageAnalysis, videoAnalysis };
  }

  private persistCaptureRecord(
    summaryInput: CaptureSummaryInput,
    summaryMarkdown: string,
    clipboardPrompt: string,
    markCount: number,
  ): Promise<AnnotatedCaptureEntity> {
    return this.repository.saveCapture({
      title: summaryInput.title,
      bundlePath: summaryInput.bundlePath,
      appName: summaryInput.appName ?? null,
      durationMs: summaryInput.durationMs,
      transcriptText: summaryInput.transcriptText,
      summaryMarkdown,
      imageAnalysis: summaryInput.imageAnalysis ?? null,
      videoAnalysis: summaryInput.videoAnalysis ?? null,
      keyframeCount: summaryInput.keyframes.length,
      markCount,
      clipboardPrompt,
      hasVideo: summaryInput.hasVideo,
      hasAudio: summaryInput.hasAudio,
    });
  }

  async resolveSafeBundleAsset(captureId: string, relativeAssetPath: string): Promise<string> {
    const capture = await this.repository.findCaptureById(captureId);
    if (!capture) throw new NotFoundException('Captura não encontrada.');
    const normalizedRel = relativeAssetPath.replace(/^\/+/, '');
    if (!normalizedRel || normalizedRel.includes('..') || normalizedRel.includes('\0')) {
      throw new BadRequestException('Caminho de arquivo inválido.');
    }
    const base = resolve(capture.bundlePath);
    const target = resolve(base, normalizedRel);
    if (!target.startsWith(`${base}/`) && target !== base) {
      throw new BadRequestException('Acesso fora da pasta da captura não é permitido.');
    }
    if (!(await pathExists(target))) throw new NotFoundException('Arquivo da captura não encontrado.');
    return target;
  }

  async zoomCaptureFrames(captureId: string, startSec: number, endSec: number, fps = 1, maxFrames = 12): Promise<string[]> {
    const capture = await this.repository.findCaptureById(captureId);
    if (!capture) throw new NotFoundException('Captura não encontrada.');
    const mp4File = join(capture.bundlePath, 'recording.mp4');
    const webmFile = join(capture.bundlePath, 'recording.webm');
    const videoFile = (await pathExists(mp4File)) ? mp4File : webmFile;
    if (!(await pathExists(videoFile))) throw new BadRequestException('O vídeo desta captura não está disponível.');

    const clampedStart = Math.max(0, startSec);
    const clampedEnd = Math.max(clampedStart + 0.5, endSec);
    const clampedFps = Math.min(Math.max(fps, 0.2), 4);
    const clampedLimit = Math.min(Math.max(Math.round(maxFrames), 1), 24);
    const zoomDir = join(capture.bundlePath, 'zoom', `${Math.round(clampedStart * 1000)}-${Math.round(clampedEnd * 1000)}`);
    await mkdir(zoomDir, { recursive: true, mode: 0o700 });

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-ss',
        String(clampedStart),
        '-to',
        String(clampedEnd),
        '-i',
        videoFile,
        '-vf',
        `fps=${clampedFps}`,
        '-frames:v',
        String(clampedLimit),
        join(zoomDir, 'frame-%02d.png'),
      ],
      { timeout: 60_000 },
    );

    const files: string[] = [];
    for (let i = 1; i <= clampedLimit; i += 1) {
      const candidate = join(zoomDir, `frame-${String(i).padStart(2, '0')}.png`);
      if (await pathExists(candidate)) files.push(candidate);
    }
    return files;
  }

  async copyPromptToClipboard(captureId: string): Promise<{ copied: boolean; prompt: string }> {
    const capture = await this.repository.findCaptureById(captureId);
    if (!capture) throw new NotFoundException('Captura não encontrada.');
    return { copied: copyTextNatively(capture.clipboardPrompt), prompt: capture.clipboardPrompt };
  }

  async deleteCapture(captureId: string): Promise<boolean> {
    const capture = await this.repository.findCaptureById(captureId);
    if (!capture) return false;
    await rm(capture.bundlePath, { recursive: true, force: true }).catch(() => undefined);
    return this.repository.deleteCapture(captureId);
  }

  private async createPrivateBundleDir(): Promise<{ slug: string; bundlePath: string }> {
    const rootDir = resolveAmbientCapturesRoot();
    await mkdir(rootDir, { recursive: true, mode: 0o700 });
    const slug = `${Date.now()}-${randomBytes(4).toString('hex')}`;
    const bundlePath = join(rootDir, slug);
    await mkdir(bundlePath, { recursive: true, mode: 0o700 });
    return { slug, bundlePath };
  }

  private async stageCandidateFrames(
    stagingDir: string,
    frames: CaptureCandidateFramePayload[] | undefined,
    fallbackVideo: string | null,
    durationMs: number,
  ): Promise<Array<{ tMs: number; path: string; reasonHint?: string }>> {
    const out: Array<{ tMs: number; path: string; reasonHint?: string }> = [];
    if (frames && frames.length > 0) {
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      for (let idx = 0; idx < frames.length; idx += 1) {
        const frame = frames[idx];
        if (!frame) continue;
        const framePath = join(stagingDir, `cand-${String(idx).padStart(4, '0')}.png`);
        await writeFile(framePath, Buffer.from(frame.pngBase64, 'base64'), { mode: 0o600 });
        out.push({ tMs: frame.tMs, path: framePath, reasonHint: frame.event });
      }
    }
    if (fallbackVideo && out.length < 3) {
      await this.extractFfmpegCandidateFrames(fallbackVideo, stagingDir, durationMs, out);
      out.sort((a, b) => a.tMs - b.tMs);
    }
    return out;
  }

  private async writeBundleArtifacts(
    bundlePath: string,
    params: {
      summaryInput: CaptureSummaryInput;
      summaryMarkdown: string;
      rawTranscript: string;
      cleanupProfile: string;
      cleanupModel: string | null;
      words: TranscriptionWord[];
      visuals: NativeProcessVisualsResponse;
    },
  ): Promise<void> {
    const { summaryInput, summaryMarkdown, visuals } = params;
    await writeFile(join(bundlePath, 'transcript.md'), `${summaryInput.transcriptText}\n`, { mode: 0o600 });
    await writeFile(join(bundlePath, 'summary.md'), summaryMarkdown, { mode: 0o600 });
    if (summaryInput.imageAnalysis) await writeFile(join(bundlePath, 'image-analysis.md'), `${summaryInput.imageAnalysis}\n`, { mode: 0o600 });
    if (summaryInput.videoAnalysis) await writeFile(join(bundlePath, 'video-analysis.md'), `${summaryInput.videoAnalysis}\n`, { mode: 0o600 });

    const manifestTmp = join(bundlePath, 'annotation.json.tmp');
    const manifestFinal = join(bundlePath, 'annotation.json');
    const manifest = {
      version: 1,
      title: summaryInput.title,
      appName: summaryInput.appName ?? null,
      createdAt: summaryInput.createdAtIso,
      durationMs: summaryInput.durationMs,
      transcript: {
        raw: params.rawTranscript,
        cleaned: summaryInput.transcriptText,
        cleanupProfile: params.cleanupProfile,
        cleanupModel: params.cleanupModel,
        words: params.words,
      },
      marks: visuals.marks,
      keyframes: summaryInput.keyframes,
      contactSheet: visuals.contactSheet,
      hasVideo: summaryInput.hasVideo,
      hasAudio: summaryInput.hasAudio,
      hasImageAnalysis: Boolean(summaryInput.imageAnalysis),
      hasVideoAnalysis: Boolean(summaryInput.videoAnalysis),
    };
    await writeFile(manifestTmp, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
    await chmod(manifestTmp, 0o600).catch(() => undefined);
    await rename(manifestTmp, manifestFinal);
  }

  private emitCaptureCompleted(capture: AnnotatedCaptureEntity, clipboardPrompt: string, copiedToClipboard: boolean): void {
    this.events.emit({
      type: 'capture.completed',
      id: capture.id,
      title: capture.title,
      bundlePath: capture.bundlePath,
      clipboardPrompt,
      copiedToClipboard,
      keyframeCount: capture.keyframeCount,
      hasImageAnalysis: Boolean(capture.imageAnalysis),
      hasVideoAnalysis: Boolean(capture.videoAnalysis),
    });
    this.events.emit({
      type: 'ambient.state',
      state: 'save_destination',
      detail: {
        kind: 'capture',
        id: capture.id,
        title: capture.title,
        bundlePath: capture.bundlePath,
        clipboardPrompt,
        copiedToClipboard,
        keyframeCount: capture.keyframeCount,
      },
    });
  }

  private async transcribeBundleAudio(
    mediaPath: string | null,
    language: string | null,
  ): Promise<{ transcript: string; language: string | null; words: TranscriptionWord[] }> {
    if (!mediaPath || !(await pathExists(mediaPath))) return { transcript: '', language, words: [] };
    try {
      const result = await this.transcription.transcribeAudio({ path: mediaPath, ...(language ? { language } : {}), wordTimestamps: true });
      return { transcript: result.transcript, language: result.language, words: resolveTranscriptWords(result) };
    } catch {
      return this.transcribeBundleWithInstalledWhisper(mediaPath, language);
    }
  }

  private async transcribeBundleWithInstalledWhisper(
    mediaPath: string,
    language: string | null,
  ): Promise<{ transcript: string; language: string | null; words: TranscriptionWord[] }> {
    const fallback = await this.findInstalledWhisperFallback();
    if (!fallback) return { transcript: '', language, words: [] };
    try {
      const local = await this.transcription.transcribeAudio({ path: mediaPath, model: fallback, ...(language ? { language } : {}), wordTimestamps: true });
      return { transcript: local.transcript, language: local.language, words: resolveTranscriptWords(local) };
    } catch {
      return { transcript: '', language, words: [] };
    }
  }

  private async findInstalledWhisperFallback(): Promise<WhisperModel | null> {
    const store = this.transcription.models;
    if (!store || typeof store.availablePath !== 'function') return null;
    for (const candidate of ['small', 'medium', 'large-v3', 'tiny'] as const) {
      const found = await store.availablePath(candidate).catch(() => null);
      if (found) return candidate;
    }
    return null;
  }

  private processVisualsNative(
    bundlePath: string,
    candidateFiles: Array<{ tMs: number; path: string; reasonHint?: string }>,
    input: FinalizeAnnotatedCaptureInput,
    words: TranscriptionWord[],
  ): NativeProcessVisualsResponse {
    const addon = loadAmbientNativeAddon();
    if (!addon || candidateFiles.length === 0) return { marks: [], keyframes: [], contactSheet: null };
    try {
      const payload = buildNativeVisualsPayload(bundlePath, candidateFiles, input, words);
      return JSON.parse(addon.processCaptureVisualsJson(JSON.stringify(payload))) as NativeProcessVisualsResponse;
    } catch {
      return { marks: [], keyframes: [], contactSheet: null };
    }
  }

  private async extractFfmpegCandidateFrames(
    videoFile: string,
    stagingDir: string,
    durationMs: number,
    out: Array<{ tMs: number; path: string; reasonHint?: string }>,
  ): Promise<void> {
    try {
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      const intervalSec = Math.max(1, Math.ceil(Math.max(1, durationMs / 1000) / 12));
      await execFileAsync('ffmpeg', ['-y', '-i', videoFile, '-vf', `fps=1/${intervalSec}`, '-frames:v', '12', join(stagingDir, 'ff-%03d.png')], {
        timeout: 45_000,
      });
      for (let i = 1; i <= 12; i += 1) {
        const framePath = join(stagingDir, `ff-${String(i).padStart(3, '0')}.png`);
        if (await pathExists(framePath)) out.push({ tMs: (i - 1) * intervalSec * 1000, path: framePath });
      }
    } catch {
      // Ignore ffmpeg unavailability or audio-only clips.
    }
  }

  private async resizeImagesForVision(
    imagePaths: readonly string[],
    maxEdge = 1280,
  ): Promise<{ dir: string; images: Array<{ base64: string; mimeType: string }> }> {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-capture-vision-'));
    const images: Array<{ base64: string; mimeType: string }> = [];
    for (let i = 0; i < imagePaths.length; i += 1) {
      const src = imagePaths[i];
      if (!src) continue;
      const dest = join(dir, `img-${i + 1}.jpg`);
      const ok = await execFileAsync(
        'ffmpeg',
        ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', `scale='min(${maxEdge},iw)':-2`, '-q:v', '4', dest],
        { timeout: 20_000 },
      ).then(
        () => true,
        () => false,
      );
      const target = ok && (await pathExists(dest)) ? dest : src;
      const bytes = await readFile(target).catch(() => null);
      if (bytes && bytes.length > 0) {
        images.push({ base64: bytes.toString('base64'), mimeType: target.endsWith('.jpg') ? 'image/jpeg' : 'image/png' });
      }
    }
    return { dir, images };
  }

  private async runAutoImageInputAnalysis(bundlePath: string, keyframes: readonly AnnotatedKeyframeSummary[], transcript: string): Promise<string | null> {
    const rawPaths = await collectExistingImagePaths(bundlePath, keyframes);
    if (rawPaths.length === 0) return null;
    const resolved = await this.contextFactory.resolveGlobalTextClient('imageInput', 'image_input', { mediaRoot: bundlePath }).catch(() => null);
    if (!resolved) return null;
    const resized = await this.resizeImagesForVision(rawPaths.slice(0, 2), 1280);
    try {
      if (resized.images.length === 0) return null;
      const prompt = [
        'Analise os prints anotados desta captura de tela (desenhos e marcações feitas pelo usuário durante a gravação).',
        'Descreva objetivamente em Markdown: 1) contexto da tela e elementos visíveis, 2) o que está destacado em cada marcação/momento, 3) texto relevante na tela (OCR) e potenciais problemas ou ações sugeridas.',
        transcript ? `\nTranscrição da fala do usuário:\n${transcript}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      return await generateTextWithRetry(
        resolved.client,
        {
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                ...resized.images.map((img) => ({ type: 'image' as const, base64: img.base64, mimeType: img.mimeType })),
              ],
            },
          ],
          maxOutputTokens: 6_000,
        },
        65_000,
      );
    } finally {
      await rm(resized.dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async extractVideoSummaryFrames(videoFile: string): Promise<{ dir: string; images: Array<{ base64: string; mimeType: string }> }> {
    const dir = await mkdtemp(join(tmpdir(), 'lilka-capture-video-'));
    await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-i',
        videoFile,
        '-vf',
        "fps=1/12,scale='min(896,iw)':-2",
        '-frames:v',
        '4',
        '-q:v',
        '5',
        join(dir, 'vf-%02d.jpg'),
      ],
      { timeout: 30_000 },
    ).catch(() => undefined);
    const images: Array<{ base64: string; mimeType: string }> = [];
    for (let i = 1; i <= 4; i += 1) {
      const candidate = join(dir, `vf-${String(i).padStart(2, '0')}.jpg`);
      if (!(await pathExists(candidate))) continue;
      const bytes = await readFile(candidate).catch(() => null);
      if (bytes && bytes.length > 0) images.push({ base64: bytes.toString('base64'), mimeType: 'image/jpeg' });
    }
    return { dir, images };
  }

  private async resolveVideoAnalysisClient(bundlePath: string) {
    const native = await this.contextFactory.resolveGlobalTextClient('videoInput', 'video_input', { mediaRoot: bundlePath }).catch(() => null);
    if (native) return native;
    return this.contextFactory.resolveGlobalTextClient('videoInput', 'image_input', { mediaRoot: bundlePath }).catch(() => null);
  }

  private async runAutoVideoInputAnalysis(bundlePath: string, videoFile: string, transcript: string): Promise<string | null> {
    const resolved = await this.resolveVideoAnalysisClient(bundlePath);
    if (!resolved) return null;
    const prompt = [
      'Analise este vídeo de tela gravado pelo usuário. Resuma em Markdown a sequência cronológica das ações na interface, transições de estado, erros visuais e pontos principais.',
      transcript ? `\nTranscrição da fala do usuário:\n${transcript}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const supportsNativeVideoFile = resolved.providerName === 'google' || resolved.providerName === 'google-vertex';
    if (supportsNativeVideoFile) {
      const direct = await generateTextWithRetry(
        resolved.client,
        {
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'video', path: videoFile },
              ],
            },
          ],
          maxOutputTokens: 6_000,
        },
        75_000,
        1,
      );
      if (direct) return direct;
    }
    return this.runVideoFrameSequenceAnalysis(resolved.client, videoFile, prompt);
  }

  private async runVideoFrameSequenceAnalysis(
    client: NonNullable<Awaited<ReturnType<DotAgentsRuntimeContextFactory['resolveGlobalTextClient']>>>['client'],
    videoFile: string,
    prompt: string,
  ): Promise<string | null> {
    const frames = await this.extractVideoSummaryFrames(videoFile);
    try {
      if (frames.images.length === 0) return null;
      return await generateTextWithRetry(
        client,
        {
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: `${prompt}\n\n(Sequência de ${frames.images.length} quadros cronológicos extraídos do vídeo.)` },
                ...frames.images.map((img) => ({ type: 'image' as const, base64: img.base64, mimeType: img.mimeType })),
              ],
            },
          ],
          maxOutputTokens: 6_000,
        },
        75_000,
      );
    } finally {
      await rm(frames.dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

function buildCaptureSummaryInput(params: {
  slug: string;
  bundlePath: string;
  input: FinalizeAnnotatedCaptureInput;
  transcriptText: string;
  keyframes: AnnotatedKeyframeSummary[];
  marks?: readonly AnnotatedMarkSummary[];
  hasContactSheet: boolean;
  hasVideo: boolean;
  videoFilename?: string;
  hasAudio: boolean;
  imageAnalysis: string | null;
  videoAnalysis: string | null;
  customTemplate?: string | null;
}): CaptureSummaryInput {
  const createdAtIso = new Date().toISOString();
  return {
    id: params.slug,
    title: resolveCaptureTitle(params.input.title, params.input.appName, createdAtIso),
    bundlePath: params.bundlePath,
    createdAtIso,
    durationMs: Math.max(1000, Math.round(params.input.durationMs)),
    appName: params.input.appName ?? null,
    windowTitle: params.input.windowTitle ?? null,
    transcriptText: params.transcriptText,
    keyframes: params.keyframes,
    marks: params.marks,
    hasContactSheet: params.hasContactSheet,
    hasVideo: params.hasVideo,
    videoFilename: params.videoFilename,
    hasAudio: params.hasAudio,
    imageAnalysis: params.imageAnalysis,
    videoAnalysis: params.videoAnalysis,
    customTemplate: params.customTemplate,
  };
}

function resolveCaptureTitle(title: string | null | undefined, appName: string | null | undefined, createdAtIso: string): string {
  if (title?.trim()) return title.trim();
  if (appName) return `Captura em ${appName}`;
  return `Captura ${createdAtIso.slice(0, 16).replace('T', ' ')}`;
}

function copyTextNatively(text: string): boolean {
  const addon = loadAmbientNativeAddon();
  if (!addon) return false;
  try {
    addon.copyTextToClipboard(text);
    return true;
  } catch {
    return false;
  }
}

async function generateTextWithRetry(
  client: NonNullable<Awaited<ReturnType<DotAgentsRuntimeContextFactory['resolveGlobalTextClient']>>>['client'],
  request: Omit<Parameters<NonNullable<Awaited<ReturnType<DotAgentsRuntimeContextFactory['resolveGlobalTextClient']>>>['client']['generateText']>[0], 'signal'>,
  attemptTimeoutMs: number,
  maxAttempts = 2,
): Promise<string | null> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await client.generateText({ ...request, signal: AbortSignal.timeout(attemptTimeoutMs) });
      const text = response.text?.trim();
      if (text) return text;
    } catch {
      // Retry transient gateway errors with a fresh per-attempt timeout.
    }
    if (attempt + 1 < maxAttempts) {
      await new Promise((done) => setTimeout(done, 2_500));
    }
  }
  return null;
}

async function collectExistingImagePaths(bundlePath: string, keyframes: readonly AnnotatedKeyframeSummary[]): Promise<string[]> {
  const candidates: string[] = [];
  for (const kf of keyframes.slice(0, 5)) {
    if (kf.cropFile) candidates.push(join(bundlePath, kf.cropFile));
    candidates.push(join(bundlePath, kf.file));
  }
  candidates.push(join(bundlePath, 'contact-sheet.png'));
  const existing = await Promise.all(candidates.map(async (p) => ((await pathExists(p)) ? p : null)));
  return existing.filter((p): p is string => p !== null);
}
