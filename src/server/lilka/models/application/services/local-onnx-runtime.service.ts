import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  type LocalChoiceDecisionInput,
  LocalOnnxInferenceContract,
  type LocalTranscriptionOutput,
  type LocalTranscriptionSegment,
} from '@/server/shared/contracts/local-onnx-inference.contract';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import type {
  DotAgentsBatchAnswer,
  DotAgentsBatchDecisionInput,
  DotAgentsChoiceDecisionResult,
  DotAgentsPredicateDecisionInput,
  DotAgentsPredicateDecisionResult,
  DotAgentsScoreDecisionInput,
  DotAgentsScoreDecisionResult,
} from '@/shared/dotagents-sdk';
import { findOnnxPresetByModelName, type LocalDownloadableModelPreset } from '@/shared/models/local-downloadable-models';
import {
  buildChoiceLabelMap,
  buildPredicateLabels,
  buildScoreLabelMap,
  decodeChoiceFromZeroShot,
  decodePredicateFromZeroShot,
  decodeScoreFromZeroShot,
  formatDecisionSequence,
  runBatchZeroShotQuestions,
  type ZeroShotClassificationOutput,
} from './local-nli-decisions.helper';
import { readPcm16Wav } from './wav-pcm-reader';

export interface LocalModelManifestEntry {
  readonly modelName: string;
  readonly presetId: string;
  readonly slot: string;
  readonly dimension?: number;
  readonly installedAt: string;
  readonly sizeBytes?: number;
}

interface LocalModelManifest {
  models: Record<string, LocalModelManifestEntry>;
}

export interface LocalModelDownloadJobState {
  readonly presetId: string;
  readonly downloading: boolean;
  readonly stage: 'idle' | 'installing-runtime' | 'downloading' | 'warming-up' | 'error';
  readonly progress: number;
  readonly receivedBytes: number;
  readonly totalBytes: number | null;
  readonly file: string | null;
  readonly error: string | null;
}

type TransformersProgressInfo = {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
};

type TransformersModule = {
  env: {
    cacheDir?: string;
    allowLocalModels?: boolean;
    allowRemoteModels?: boolean;
  };
  pipeline: (
    task: 'feature-extraction' | 'automatic-speech-recognition' | 'zero-shot-classification',
    model: string,
    options?: Record<string, unknown>,
  ) => Promise<DisposablePipeline>;
};

type DisposablePipeline = ((...args: unknown[]) => Promise<unknown>) & {
  dispose?: () => Promise<void>;
};

type MutableJob = {
  presetId: string;
  cancelled: boolean;
  downloading: boolean;
  stage: LocalModelDownloadJobState['stage'];
  progress: number;
  receivedBytes: number;
  totalBytes: number | null;
  file: string | null;
  error: string | null;
  fileLoaded: Map<string, { loaded: number; total: number }>;
};

const IDLE_EVICTION_MS = 10 * 60_000;
const EVICTION_CHECK_INTERVAL_MS = 60_000;

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

function sumFileLoaded(fileLoaded: ReadonlyMap<string, { loaded: number; total: number }>): { received: number; total: number } {
  let received = 0;
  let total = 0;
  for (const entry of fileLoaded.values()) {
    received += entry.loaded;
    total += entry.total;
  }
  return { received, total };
}

function hasByteTotals(info: TransformersProgressInfo): info is TransformersProgressInfo & { file: string; loaded: number; total: number } {
  return typeof info.file === 'string' && typeof info.loaded === 'number' && typeof info.total === 'number' && info.total > 0;
}

function updateJobProgress(job: MutableJob, fallbackTotal: number, info: TransformersProgressInfo): void {
  if (info.file) job.file = info.file;
  if (hasByteTotals(info)) {
    job.fileLoaded.set(info.file, { loaded: info.loaded, total: info.total });
    const { received, total } = sumFileLoaded(job.fileLoaded);
    job.receivedBytes = received;
    job.totalBytes = Math.max(total, fallbackTotal);
    job.progress = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : job.progress;
    return;
  }
  if (typeof info.progress === 'number' && Number.isFinite(info.progress)) {
    job.progress = Math.min(99, Math.round(info.progress));
  }
}

@Injectable()
export class LocalOnnxRuntimeService extends LocalOnnxInferenceContract implements OnModuleDestroy {
  private readonly jobs = new Map<string, MutableJob>();
  private readonly pipelines = new Map<string, { instance: DisposablePipeline; lastUsedAt: number }>();
  private readonly pipelineLoads = new Map<string, Promise<DisposablePipeline>>();
  private transformersPromise: Promise<TransformersModule> | null = null;
  private evictionTimer?: ReturnType<typeof setInterval>;

  constructor(@InjectPinoLogger(LocalOnnxRuntimeService.name) private readonly logger: PinoLogger) {
    super();
    this.evictionTimer = setInterval(() => {
      void this.evictIdlePipelines();
    }, EVICTION_CHECK_INTERVAL_MS);
    this.evictionTimer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.evictionTimer) clearInterval(this.evictionTimer);
    for (const [key, entry] of this.pipelines.entries()) {
      this.pipelines.delete(key);
      await entry.instance.dispose?.().catch(() => undefined);
    }
  }

  private get baseDir(): string {
    return join(resolveLilkaDataDirectory(), 'local-models');
  }

  private get cacheDir(): string {
    return join(this.baseDir, 'huggingface');
  }

  private get manifestPath(): string {
    return join(this.baseDir, 'manifest.json');
  }

  private get runtimeDir(): string {
    return join(resolveLilkaDataDirectory(), 'local-runtime');
  }

  async readManifest(): Promise<LocalModelManifest> {
    try {
      const raw = await readFile(this.manifestPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<LocalModelManifest>;
      return { models: parsed.models && typeof parsed.models === 'object' ? parsed.models : {} };
    } catch {
      return { models: {} };
    }
  }

  private async writeManifest(manifest: LocalModelManifest): Promise<void> {
    await mkdir(this.baseDir, { recursive: true, mode: 0o700 });
    await writeFile(this.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  async isInstalled(presetId: string): Promise<boolean> {
    const manifest = await this.readManifest();
    return Boolean(manifest.models[presetId]);
  }

  async getManifestEntry(presetId: string): Promise<LocalModelManifestEntry | null> {
    const manifest = await this.readManifest();
    return manifest.models[presetId] ?? null;
  }

  getJobState(presetId: string): LocalModelDownloadJobState | null {
    const job = this.jobs.get(presetId);
    if (!job) return null;
    return {
      presetId: job.presetId,
      downloading: job.downloading,
      stage: job.stage,
      progress: job.progress,
      receivedBytes: job.receivedBytes,
      totalBytes: job.totalBytes,
      file: job.file,
      error: job.error,
    };
  }

  cancelDownload(presetId: string): void {
    const job = this.jobs.get(presetId);
    if (!job?.downloading) return;
    job.cancelled = true;
    job.downloading = false;
    job.stage = 'error';
    job.error = 'Download cancelled';
  }

  startDownload(preset: LocalDownloadableModelPreset, onComplete?: (entry: LocalModelManifestEntry) => Promise<void>): LocalModelDownloadJobState {
    const current = this.jobs.get(preset.id);
    if (current?.downloading) return this.getJobState(preset.id)!;

    const job: MutableJob = {
      presetId: preset.id,
      cancelled: false,
      downloading: true,
      stage: 'installing-runtime',
      progress: 0,
      receivedBytes: 0,
      totalBytes: preset.approximateBytes,
      file: null,
      error: null,
      fileLoaded: new Map(),
    };
    this.jobs.set(preset.id, job);
    void this.runDownload(preset, job, onComplete);
    return this.getJobState(preset.id)!;
  }

  async deleteModel(preset: LocalDownloadableModelPreset): Promise<void> {
    this.cancelDownload(preset.id);
    const taskKey = `${this.taskForSlot(preset.slot)}:${preset.modelName}`;
    const cached = this.pipelines.get(taskKey);
    if (cached) {
      this.pipelines.delete(taskKey);
      await cached.instance.dispose?.().catch(() => undefined);
    }

    const manifest = await this.readManifest();
    delete manifest.models[preset.id];
    await this.writeManifest(manifest);

    const [org, name] = preset.modelName.split('/');
    const candidates = [join(this.cacheDir, ...preset.modelName.split('/')), ...(org && name ? [join(this.cacheDir, `models--${org}--${name}`)] : [])];
    for (const candidate of candidates) {
      await rm(candidate, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  ensureRuntimeLoaded(onStage?: (stage: 'installing-runtime') => void): Promise<TransformersModule> {
    if (!this.transformersPromise) {
      this.transformersPromise = this.loadTransformersModule(onStage).catch((error) => {
        this.transformersPromise = null;
        throw error;
      });
    }
    return this.transformersPromise;
  }

  private async loadTransformersModule(onStage?: (stage: 'installing-runtime') => void): Promise<TransformersModule> {
    let mod: TransformersModule;
    try {
      // Keep literal specifier so knip recognizes @huggingface/transformers as used.
      mod = (await import('@huggingface/transformers')) as unknown as TransformersModule;
    } catch {
      mod = await this.loadFromRuntimeDirectory(onStage);
    }
    await mkdir(this.cacheDir, { recursive: true, mode: 0o700 });
    mod.env.cacheDir = this.cacheDir;
    mod.env.allowLocalModels = true;
    mod.env.allowRemoteModels = true;
    return mod;
  }

  private async loadFromRuntimeDirectory(onStage?: (stage: 'installing-runtime') => void): Promise<TransformersModule> {
    const pkgDir = join(this.runtimeDir, 'node_modules', '@huggingface', 'transformers');
    if (!(await pathExists(pkgDir))) {
      await this.bootstrapRuntimeDirectory(onStage);
    }
    for (const candidate of [join(pkgDir, 'dist', 'transformers.node.mjs'), join(pkgDir, 'dist', 'transformers.js')]) {
      if (await pathExists(candidate)) {
        return (await import(pathToFileURL(candidate).href)) as TransformersModule;
      }
    }
    const req = createRequire(join(this.runtimeDir, 'package.json'));
    return (await import(pathToFileURL(req.resolve('@huggingface/transformers')).href)) as TransformersModule;
  }

  private async bootstrapRuntimeDirectory(onStage?: (stage: 'installing-runtime') => void): Promise<void> {
    onStage?.('installing-runtime');
    await mkdir(this.runtimeDir, { recursive: true, mode: 0o700 });
    const pkgJsonPath = join(this.runtimeDir, 'package.json');
    if (!(await pathExists(pkgJsonPath))) {
      await writeFile(pkgJsonPath, `${JSON.stringify({ name: 'lilka-local-runtime', private: true }, null, 2)}\n`, 'utf8');
    }
    this.logger.info(`Bootstrapping @huggingface/transformers into ${this.runtimeDir}`);
    const proc = Bun.spawn([process.execPath, 'add', '@huggingface/transformers'], { cwd: this.runtimeDir, stdout: 'pipe', stderr: 'pipe' });
    const [exitCode, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
    if (exitCode !== 0) {
      throw new Error(`Failed to install @huggingface/transformers runtime (exit ${exitCode}): ${stderr.trim()}`);
    }
  }

  private taskForSlot(slot: string): 'feature-extraction' | 'automatic-speech-recognition' | 'zero-shot-classification' {
    if (slot === 'transcription') return 'automatic-speech-recognition';
    if (slot === 'decisions') return 'zero-shot-classification';
    return 'feature-extraction';
  }

  private async persistManifestEntry(preset: LocalDownloadableModelPreset, job: MutableJob, dimension?: number): Promise<LocalModelManifestEntry> {
    const entry: LocalModelManifestEntry = {
      modelName: preset.modelName,
      presetId: preset.id,
      slot: preset.slot,
      ...(dimension ? { dimension } : {}),
      installedAt: new Date().toISOString(),
      sizeBytes: job.receivedBytes > 0 ? job.receivedBytes : preset.approximateBytes,
    };
    const manifest = await this.readManifest();
    manifest.models[preset.id] = entry;
    await this.writeManifest(manifest);
    return entry;
  }

  private async runDownload(
    preset: LocalDownloadableModelPreset,
    job: MutableJob,
    onComplete?: (entry: LocalModelManifestEntry) => Promise<void>,
  ): Promise<void> {
    try {
      await this.ensureRuntimeLoaded(() => {
        job.stage = 'installing-runtime';
      });
      if (job.cancelled) return;

      job.stage = 'downloading';
      const task = this.taskForSlot(preset.slot);
      const instance = await this.createPipeline(task, preset.modelName, (info) => {
        if (!job.cancelled) updateJobProgress(job, preset.approximateBytes, info);
      });
      if (job.cancelled) {
        await instance.dispose?.().catch(() => undefined);
        return;
      }

      this.pipelines.set(`${task}:${preset.modelName}`, { instance, lastUsedAt: Date.now() });
      const dimension = await this.warmupIfEmbedding(instance, preset, job);
      const entry = await this.persistManifestEntry(preset, job, dimension);
      if (onComplete) await onComplete(entry);

      job.progress = 100;
      job.stage = 'idle';
      job.downloading = false;
      this.logger.info(`Local ONNX model ready: ${preset.modelName} (${preset.slot})`);
    } catch (error) {
      if (job.cancelled) return;
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Local ONNX download failed for ${preset.modelName}: ${message}`);
      job.downloading = false;
      job.stage = 'error';
      job.error = message;
    }
  }

  private async warmupIfEmbedding(instance: DisposablePipeline, preset: LocalDownloadableModelPreset, job: MutableJob): Promise<number | undefined> {
    if (preset.slot !== 'embeddings') return preset.dimension;
    job.stage = 'warming-up';
    const sample = await this.runEmbeddingOnPipeline(instance, preset, ['ok'], 'passage');
    return sample[0]?.length ?? preset.dimension;
  }

  private async createPipeline(
    task: 'feature-extraction' | 'automatic-speech-recognition' | 'zero-shot-classification',
    modelName: string,
    progressCallback?: (info: TransformersProgressInfo) => void,
  ): Promise<DisposablePipeline> {
    const mod = await this.ensureRuntimeLoaded();
    return mod.pipeline(task, modelName, {
      dtype: 'q8',
      ...(progressCallback ? { progress_callback: progressCallback } : {}),
    });
  }

  private getPipeline(
    task: 'feature-extraction' | 'automatic-speech-recognition' | 'zero-shot-classification',
    modelName: string,
  ): Promise<DisposablePipeline> {
    const key = `${task}:${modelName}`;
    const existing = this.pipelines.get(key);
    if (existing) {
      existing.lastUsedAt = Date.now();
      return Promise.resolve(existing.instance);
    }
    const pending = this.pipelineLoads.get(key);
    if (pending) return pending;

    const load = this.createPipeline(task, modelName)
      .then((instance) => {
        this.pipelines.set(key, { instance, lastUsedAt: Date.now() });
        return instance;
      })
      .finally(() => {
        this.pipelineLoads.delete(key);
      });
    this.pipelineLoads.set(key, load);
    return load;
  }

  private async evictIdlePipelines(): Promise<void> {
    const now = Date.now();
    for (const [key, entry] of this.pipelines.entries()) {
      if (now - entry.lastUsedAt < IDLE_EVICTION_MS) continue;
      this.pipelines.delete(key);
      await entry.instance.dispose?.().catch(() => undefined);
    }
  }

  private applyEmbeddingPrefix(texts: readonly string[], preset: LocalDownloadableModelPreset | undefined, mode?: 'query' | 'passage'): string[] {
    if (!preset) return [...texts];
    const prefix = mode === 'query' ? preset.queryPrefix : mode === 'passage' ? preset.passagePrefix : undefined;
    if (!prefix) return [...texts];
    return texts.map((text) => (text.startsWith(prefix) ? text : `${prefix}${text}`));
  }

  private async runEmbeddingOnPipeline(
    extractor: DisposablePipeline,
    preset: LocalDownloadableModelPreset | undefined,
    texts: string[],
    mode?: 'query' | 'passage',
  ): Promise<number[][]> {
    const prepared = this.applyEmbeddingPrefix(texts, preset, mode);
    const output = (await extractor(prepared, { pooling: 'mean', normalize: true })) as { tolist?: () => number[][] | number[] };
    const raw = output?.tolist?.();
    if (!Array.isArray(raw)) throw new Error('Invalid embedding tensor returned by local ONNX runtime.');
    if (raw.length === 0) return [];
    return typeof raw[0] === 'number' ? [raw as number[]] : (raw as number[][]);
  }

  override async embed(modelId: string, texts: string[], mode?: 'query' | 'passage'): Promise<number[][]> {
    if (texts.length === 0) return [];
    const extractor = await this.getPipeline('feature-extraction', modelId);
    return this.runEmbeddingOnPipeline(extractor, findOnnxPresetByModelName(modelId), texts, mode);
  }

  override async transcribeWav(modelId: string, wavPath: string, language?: string): Promise<LocalTranscriptionOutput> {
    const parsed = readPcm16Wav(new Uint8Array(await readFile(wavPath)));
    const transcriber = await this.getPipeline('automatic-speech-recognition', modelId);
    const options: Record<string, unknown> = { chunk_length_s: 30, stride_length_s: 5, return_timestamps: true };
    if (language?.trim()) {
      options.language = language.trim().split(/[-_]/)[0].toLowerCase();
      options.task = 'transcribe';
    }
    const result = (await transcriber(parsed.samples, options)) as {
      text?: string;
      chunks?: Array<{ text?: string; timestamp?: [number | null, number | null] }>;
    };
    const segments: LocalTranscriptionSegment[] = (result.chunks ?? [])
      .map((chunk) => ({
        start: Number((chunk.timestamp?.[0] ?? 0).toFixed(2)),
        end: Number((chunk.timestamp?.[1] ?? parsed.durationSeconds).toFixed(2)),
        text: (chunk.text ?? '').trim(),
      }))
      .filter((seg) => seg.text.length > 0);
    const transcript = (result.text ?? segments.map((s) => s.text).join(' ')).trim();
    return {
      transcript,
      language: language?.trim() || null,
      durationSeconds: parsed.durationSeconds || null,
      segments: segments.length > 0 ? segments : transcript ? [{ start: 0, end: parsed.durationSeconds, text: transcript }] : [],
    };
  }

  private async runZeroShot(modelId: string, sequence: string, labels: string[]): Promise<ZeroShotClassificationOutput> {
    const classifier = await this.getPipeline('zero-shot-classification', modelId);
    return (await classifier(sequence, labels, { multi_label: false })) as ZeroShotClassificationOutput;
  }

  override async decidePredicate(modelId: string, input: DotAgentsPredicateDecisionInput): Promise<DotAgentsPredicateDecisionResult> {
    const sequence = formatDecisionSequence(input.state, input.prompt);
    const { trueLabel, falseLabel, labels } = buildPredicateLabels(input.trueDescription, input.falseDescription);
    return decodePredicateFromZeroShot(await this.runZeroShot(modelId, sequence, labels), trueLabel, falseLabel);
  }

  override async decideChoice<TId extends string>(modelId: string, input: LocalChoiceDecisionInput): Promise<DotAgentsChoiceDecisionResult<TId>> {
    if (input.options.length === 0) return { selectedId: null, abstained: true, probabilities: {} };
    const sequence = formatDecisionSequence(input.state, input.prompt);
    const { labels, labelToId } = buildChoiceLabelMap(input.options);
    return decodeChoiceFromZeroShot<TId>(await this.runZeroShot(modelId, sequence, labels), labelToId);
  }

  override async decideScore(modelId: string, input: DotAgentsScoreDecisionInput): Promise<DotAgentsScoreDecisionResult> {
    if (input.legend.length === 0) return { expected: 0, confidence: 0, probabilities: {} };
    const sequence = formatDecisionSequence(input.state, input.prompt);
    const { labels, labelToValue } = buildScoreLabelMap(input.legend);
    return decodeScoreFromZeroShot(await this.runZeroShot(modelId, sequence, labels), labelToValue);
  }

  override decideBatch(modelId: string, input: DotAgentsBatchDecisionInput): Promise<Record<string, DotAgentsBatchAnswer>> {
    return runBatchZeroShotQuestions(input.state, input.questions, (sequence, labels) => this.runZeroShot(modelId, sequence, labels));
  }
}
