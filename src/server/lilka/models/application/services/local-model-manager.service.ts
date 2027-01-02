import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import type { CapabilityModelSlot, DefaultCapabilityModelsMap } from '@/shared/models/capability-defaults.schema';
import { getLocalPresetById, type LocalDownloadableModelPreset, listLocalPresetsForSlot } from '@/shared/models/local-downloadable-models';
import { ModelEntity } from '../../domain/entities/model.entity';
import { ModelsRepository } from '../../domain/repositories/models.repository';
import { LocalOnnxRuntimeService } from './local-onnx-runtime.service';

export interface LocalModelStatusItem {
  readonly id: string;
  readonly engine: LocalDownloadableModelPreset['engine'];
  readonly modelName: string;
  readonly displayName: string;
  readonly slot: CapabilityModelSlot;
  readonly descriptionKey: string;
  readonly sizeLabel: string;
  readonly approximateBytes: number;
  readonly recommended: boolean;
  readonly dimension: number | null;
  readonly languages: string | null;
  readonly installed: boolean;
  readonly catalogModelId: string | null;
  readonly isActiveDefault: boolean;
  readonly downloading: boolean;
  readonly stage: 'idle' | 'installing-runtime' | 'downloading' | 'warming-up' | 'error';
  readonly progress: number;
  readonly receivedBytes: number;
  readonly totalBytes: number | null;
  readonly error: string | null;
}

export interface LocalModelsCatalogResponse {
  readonly ollamaAvailable: boolean;
  readonly models: LocalModelStatusItem[];
}

type OllamaPullJob = {
  controller: AbortController;
  downloading: boolean;
  stage: LocalModelStatusItem['stage'];
  progress: number;
  receivedBytes: number;
  totalBytes: number | null;
  error: string | null;
};

type UserSettingsRow = {
  id: string;
  defaultCapabilityModels: string | DefaultCapabilityModelsMap | null;
  embeddingModelId: string | null;
  embeddingCredentialId: string | null;
  transcriptionModelId: string | null;
  transcriptionCredentialId: string | null;
};

const DEFAULT_OLLAMA_ROOT = 'http://127.0.0.1:11434';
const OLLAMA_CACHE_TTL_MS = 10_000;

function extractOllamaNames(payload: { models?: Array<{ name?: string; model?: string }> }): Set<string> {
  const names = new Set<string>();
  for (const entry of payload.models ?? []) {
    const name = (entry.name ?? entry.model ?? '').trim();
    if (!name) continue;
    names.add(name);
    if (name.endsWith(':latest')) names.add(name.slice(0, -':latest'.length));
  }
  return names;
}

function applyNdjsonProgressLine(line: string, job: OllamaPullJob, fallbackTotal: number): void {
  const trimmed = line.trim();
  if (!trimmed) return;
  const event = JSON.parse(trimmed) as { error?: string; completed?: number; total?: number };
  if (event.error) throw new Error(event.error);
  if (typeof event.completed === 'number') job.receivedBytes = event.completed;
  if (typeof event.total === 'number' && event.total > 0) job.totalBytes = event.total;
  const total = job.totalBytes ?? fallbackTotal;
  if (total > 0) job.progress = Math.min(99, Math.round((job.receivedBytes / total) * 100));
}

function hasOllamaModel(ollamaModels: ReadonlySet<string>, modelName: string): boolean {
  return ollamaModels.has(modelName) || ollamaModels.has(`${modelName}:latest`);
}

type LocalJobSnapshot = {
  downloading: boolean;
  stage: LocalModelStatusItem['stage'];
  progress: number;
  receivedBytes: number;
  totalBytes: number | null;
  error: string | null;
};

function resolveJobDisplay(job: LocalJobSnapshot | null, installed: boolean, approximateBytes: number) {
  if (!job) {
    return {
      downloading: false,
      stage: 'idle' as const,
      progress: installed ? 100 : 0,
      receivedBytes: 0,
      totalBytes: approximateBytes,
      error: null,
    };
  }
  return {
    downloading: job.downloading,
    stage: job.stage,
    progress: job.progress,
    receivedBytes: job.receivedBytes,
    totalBytes: job.totalBytes ?? approximateBytes,
    error: job.error,
  };
}

function formatStatusItem(params: {
  preset: LocalDownloadableModelPreset;
  catalogModelId: string | null;
  activeId: string | null;
  installed: boolean;
  dimension: number | null;
  job: LocalJobSnapshot | null;
}): LocalModelStatusItem {
  const { preset, catalogModelId, activeId, installed, dimension, job } = params;
  return {
    id: preset.id,
    engine: preset.engine,
    modelName: preset.modelName,
    displayName: preset.displayName,
    slot: preset.slot,
    descriptionKey: preset.descriptionKey,
    sizeLabel: preset.sizeLabel,
    approximateBytes: preset.approximateBytes,
    recommended: preset.recommended,
    dimension,
    languages: preset.languages ?? null,
    installed,
    catalogModelId,
    isActiveDefault: Boolean(catalogModelId && activeId === catalogModelId),
    ...resolveJobDisplay(job, installed, preset.approximateBytes),
  };
}

@Injectable()
export class LocalModelManagerService {
  private readonly ollamaJobs = new Map<string, OllamaPullJob>();
  private readonly embeddingChangeListeners = new Set<() => Promise<void>>();
  private ollamaTagsCache: { expiresAt: number; available: boolean; models: Set<string> } | null = null;

  constructor(
    @InjectPinoLogger(LocalModelManagerService.name) private readonly logger: PinoLogger,
    // nestjs-doctor-ignore-next-line architecture/no-orm-in-services
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly modelsRepository: ModelsRepository,
    private readonly onnxRuntime: LocalOnnxRuntimeService,
  ) {}

  /** Allows KnowledgeLabsModule to subscribe without introducing a circular NestJS dependency. */
  registerEmbeddingChangeListener(listener: () => Promise<void>): () => void {
    this.embeddingChangeListeners.add(listener);
    return () => {
      this.embeddingChangeListeners.delete(listener);
    };
  }

  private async notifyEmbeddingChanged(): Promise<void> {
    for (const listener of this.embeddingChangeListeners) {
      await listener().catch((error) => {
        this.logger.warn(`Embedding change listener failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    }
  }

  private async resolveOllamaRoot(): Promise<string> {
    try {
      const provider = await this.dataSource.getRepository(ProviderEntity).findOneBy({ name: ProviderName.OLLAMA });
      return (provider?.baseUrl?.trim() || DEFAULT_OLLAMA_ROOT).replace(/\/+$/, '').replace(/\/v1$/i, '');
    } catch {
      return DEFAULT_OLLAMA_ROOT;
    }
  }

  private async probeOllama(force = false): Promise<{ available: boolean; models: Set<string> }> {
    const now = Date.now();
    if (!force && this.ollamaTagsCache && this.ollamaTagsCache.expiresAt > now) {
      return { available: this.ollamaTagsCache.available, models: this.ollamaTagsCache.models };
    }
    const root = await this.resolveOllamaRoot();
    try {
      const response = await fetch(`${root}/api/tags`, { signal: AbortSignal.timeout(1_500) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const names = extractOllamaNames((await response.json()) as { models?: Array<{ name?: string; model?: string }> });
      this.ollamaTagsCache = { expiresAt: now + OLLAMA_CACHE_TTL_MS, available: true, models: names };
      return { available: true, models: names };
    } catch {
      const empty = new Set<string>();
      this.ollamaTagsCache = { expiresAt: now + OLLAMA_CACHE_TTL_MS, available: false, models: empty };
      return { available: false, models: empty };
    }
  }

  private async readSettingsRow(): Promise<UserSettingsRow | null> {
    try {
      const rows = (await this.dataSource.query(
        'SELECT id, defaultCapabilityModels, embeddingModelId, embeddingCredentialId, transcriptionModelId, transcriptionCredentialId FROM user_settings_entity LIMIT 1',
      )) as UserSettingsRow[];
      return rows[0] ?? null;
    } catch {
      return null;
    }
  }

  private parseDefaults(raw: string | DefaultCapabilityModelsMap | null | undefined): DefaultCapabilityModelsMap {
    if (!raw) return {};
    if (typeof raw === 'object') return { ...raw };
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object' ? { ...(parsed as DefaultCapabilityModelsMap) } : {};
    } catch {
      return {};
    }
  }

  private activeModelIdForSlot(row: UserSettingsRow | null, slot: CapabilityModelSlot): string | null {
    if (!row) return null;
    const fromDefaults = this.parseDefaults(row.defaultCapabilityModels)[slot]?.modelId?.trim();
    if (fromDefaults) return fromDefaults;
    if (slot === 'embeddings') return row.embeddingModelId?.trim() || null;
    return slot === 'transcription' ? row.transcriptionModelId?.trim() || null : null;
  }

  private async findCatalogModelId(preset: LocalDownloadableModelPreset): Promise<string | null> {
    const providerName = preset.engine === 'local-onnx' ? ProviderName.LOCAL_ONNX : ProviderName.OLLAMA;
    const provider = await this.dataSource.getRepository(ProviderEntity).findOneBy({ name: providerName });
    if (!provider) return null;
    const model = await this.dataSource.getRepository(ModelEntity).findOne({ where: { provider: { id: provider.id }, name: preset.modelName } });
    return model?.id ?? null;
  }

  private async buildStatusItem(
    preset: LocalDownloadableModelPreset,
    ollamaModels: ReadonlySet<string>,
    settingsRow: UserSettingsRow | null,
  ): Promise<LocalModelStatusItem> {
    const isOnnx = preset.engine === 'local-onnx';
    const [catalogModelId, manifestEntry] = await Promise.all([
      this.findCatalogModelId(preset),
      isOnnx ? this.onnxRuntime.getManifestEntry(preset.id) : Promise.resolve(null),
    ]);
    return formatStatusItem({
      preset,
      catalogModelId,
      activeId: this.activeModelIdForSlot(settingsRow, preset.slot),
      installed: isOnnx ? Boolean(manifestEntry) : hasOllamaModel(ollamaModels, preset.modelName),
      dimension: manifestEntry?.dimension ?? preset.dimension ?? null,
      job: isOnnx ? this.onnxRuntime.getJobState(preset.id) : (this.ollamaJobs.get(preset.id) ?? null),
    });
  }

  async listLocalModels(slot?: CapabilityModelSlot): Promise<LocalModelsCatalogResponse> {
    const [ollama, settingsRow] = await Promise.all([this.probeOllama(), this.readSettingsRow()]);
    const models = await Promise.all(listLocalPresetsForSlot(slot).map((preset) => this.buildStatusItem(preset, ollama.models, settingsRow)));
    return { ollamaAvailable: ollama.available, models };
  }

  async downloadLocalModel(input: { presetId: string; activateAsDefault?: boolean }): Promise<LocalModelStatusItem> {
    const preset = this.requirePreset(input.presetId);
    const activateAsDefault = input.activateAsDefault ?? true;
    await this.triggerDownloadForPreset(preset, activateAsDefault);
    const [ollama, settingsRow] = await Promise.all([this.probeOllama(), this.readSettingsRow()]);
    return this.buildStatusItem(preset, ollama.models, settingsRow);
  }

  private async triggerDownloadForPreset(preset: LocalDownloadableModelPreset, activateAsDefault: boolean): Promise<void> {
    if (preset.engine === 'local-onnx') {
      this.onnxRuntime.startDownload(preset, async () => {
        const model = await this.ensureProviderAndModel(preset);
        if (activateAsDefault) await this.activateDefaultSlot(preset, model.id);
      });
      return;
    }
    const ollama = await this.probeOllama(true);
    if (!ollama.available) {
      throw new BadRequestException('Ollama não está acessível localmente. Inicie o Ollama ou escolha um modelo Local (ONNX).');
    }
    if (hasOllamaModel(ollama.models, preset.modelName)) {
      const model = await this.ensureProviderAndModel(preset);
      if (activateAsDefault) await this.activateDefaultSlot(preset, model.id);
      return;
    }
    this.startOllamaPull(preset, activateAsDefault);
  }

  cancelLocalModelDownload(presetId: string): Promise<{ cancelled: boolean }> {
    const preset = this.requirePreset(presetId);
    if (preset.engine === 'local-onnx') {
      this.onnxRuntime.cancelDownload(preset.id);
      return Promise.resolve({ cancelled: true });
    }
    const job = this.ollamaJobs.get(preset.id);
    if (!job?.downloading) return Promise.resolve({ cancelled: false });
    job.controller.abort();
    job.downloading = false;
    job.stage = 'error';
    job.error = 'Download cancelled';
    return Promise.resolve({ cancelled: true });
  }

  async activateLocalModel(presetId: string): Promise<LocalModelStatusItem> {
    const preset = this.requirePreset(presetId);
    await this.assertPresetInstalled(preset);
    const model = await this.ensureProviderAndModel(preset);
    await this.activateDefaultSlot(preset, model.id);
    const [ollama, settingsRow] = await Promise.all([this.probeOllama(), this.readSettingsRow()]);
    return this.buildStatusItem(preset, ollama.models, settingsRow);
  }

  private async assertPresetInstalled(preset: LocalDownloadableModelPreset): Promise<void> {
    if (preset.engine === 'local-onnx') {
      if (!(await this.onnxRuntime.isInstalled(preset.id))) {
        throw new NotFoundException(`O modelo local "${preset.displayName}" ainda não foi baixado.`);
      }
      return;
    }
    const ollama = await this.probeOllama(true);
    if (!ollama.available) throw new BadRequestException('Ollama não está acessível localmente.');
    if (!hasOllamaModel(ollama.models, preset.modelName)) {
      throw new NotFoundException(`O modelo Ollama "${preset.modelName}" ainda não foi baixado.`);
    }
  }

  async deleteLocalModel(presetId: string): Promise<{ deleted: boolean }> {
    const preset = this.requirePreset(presetId);
    const catalogModelId = await this.findCatalogModelId(preset);
    if (preset.engine === 'local-onnx') {
      await this.onnxRuntime.deleteModel(preset);
    } else {
      await this.cancelLocalModelDownload(preset.id);
      const root = await this.resolveOllamaRoot();
      await fetch(`${root}/api/delete`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: preset.modelName }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => undefined);
      this.ollamaTagsCache = null;
    }
    if (catalogModelId) await this.clearDefaultSlotIfMatches(preset.slot, catalogModelId);
    return { deleted: true };
  }

  private requirePreset(presetId: string): LocalDownloadableModelPreset {
    const preset = getLocalPresetById(presetId);
    if (!preset) throw new BadRequestException(`Unknown local model preset: ${presetId}`);
    return preset;
  }

  private startOllamaPull(preset: LocalDownloadableModelPreset, activateAsDefault: boolean): void {
    if (this.ollamaJobs.get(preset.id)?.downloading) return;
    const job: OllamaPullJob = {
      controller: new AbortController(),
      downloading: true,
      stage: 'downloading',
      progress: 0,
      receivedBytes: 0,
      totalBytes: preset.approximateBytes,
      error: null,
    };
    this.ollamaJobs.set(preset.id, job);
    void this.runOllamaPullJob(preset, job, activateAsDefault);
  }

  private async runOllamaPullJob(preset: LocalDownloadableModelPreset, job: OllamaPullJob, activateAsDefault: boolean): Promise<void> {
    try {
      const root = await this.resolveOllamaRoot();
      const response = await fetch(`${root}/api/pull`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: preset.modelName, stream: true }),
        signal: job.controller.signal,
      });
      if (!response.ok || !response.body) throw new Error(`Ollama pull returned HTTP ${response.status}`);
      await this.consumeOllamaPullStream(response.body, job, preset.approximateBytes);
      this.ollamaTagsCache = null;
      const model = await this.ensureProviderAndModel(preset);
      if (activateAsDefault) await this.activateDefaultSlot(preset, model.id);
      job.progress = 100;
      job.stage = 'idle';
      job.downloading = false;
    } catch (error) {
      if (job.controller.signal.aborted) return;
      job.downloading = false;
      job.stage = 'error';
      job.error = error instanceof Error ? error.message : String(error);
    }
  }

  private async consumeOllamaPullStream(stream: ReadableStream<Uint8Array>, job: OllamaPullJob, fallbackTotal: number): Promise<void> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) applyNdjsonProgressLine(line, job, fallbackTotal);
      }
    } finally {
      reader.releaseLock();
    }
  }

  private async ensureProviderAndModel(preset: LocalDownloadableModelPreset): Promise<ModelEntity> {
    const providerName = preset.engine === 'local-onnx' ? ProviderName.LOCAL_ONNX : ProviderName.OLLAMA;
    const providerBaseUrl = preset.engine === 'local-onnx' ? 'local://onnx' : 'http://localhost:11434/v1';

    const provider = await runSerializedTransaction(this.dataSource, async (manager) => {
      const repo = manager.getRepository(ProviderEntity);
      const found = await repo.findOneBy({ name: providerName });
      if (found) return found;
      return repo.save(
        repo.create({
          id: randomUUID(),
          name: providerName,
          baseUrl: providerBaseUrl,
          apiKey: '',
          billingMode: ProviderBillingMode.LOCAL,
          configurationRequired: false,
          credentials: [],
          authFields: [],
        }),
      );
    });

    const payload = {
      interactionKind: preset.interactionKind,
      inputModalities: [...preset.inputModalities],
      outputModalities: [...preset.outputModalities],
      pipelineTag: preset.pipelineTag ?? null,
      capabilitiesManualOverride: true,
      supportsTools: preset.interactionKind === 'generative',
      supportsStreaming: preset.interactionKind === 'generative',
    };
    const existing = await this.dataSource.getRepository(ModelEntity).findOne({ where: { provider: { id: provider.id }, name: preset.modelName } });
    const id = existing
      ? (await this.modelsRepository.update(existing.id, payload), existing.id)
      : (await this.modelsRepository.create({ providerId: provider.id, name: preset.modelName, ...payload })).id;
    return this.dataSource.getRepository(ModelEntity).findOneOrFail({ where: { id: id as UUID }, relations: { provider: true } });
  }

  private async activateDefaultSlot(preset: LocalDownloadableModelPreset, catalogModelId: string): Promise<void> {
    await runSerializedTransaction(this.dataSource, async (manager) => {
      const rows = (await manager.query('SELECT id, defaultCapabilityModels FROM user_settings_entity LIMIT 1')) as Array<{
        id: string;
        defaultCapabilityModels: string | null;
      }>;
      if (rows.length === 0) return;
      const defaults = this.parseDefaults(rows[0].defaultCapabilityModels);
      defaults[preset.slot] = { modelId: catalogModelId, credentialId: null };
      const serialized = JSON.stringify(defaults);
      if (preset.slot === 'embeddings') {
        await manager.query('UPDATE user_settings_entity SET defaultCapabilityModels = ?, embeddingModelId = ?, embeddingCredentialId = NULL WHERE id = ?', [
          serialized,
          catalogModelId,
          rows[0].id,
        ]);
      } else if (preset.slot === 'transcription') {
        await manager.query(
          'UPDATE user_settings_entity SET defaultCapabilityModels = ?, transcriptionModelId = ?, transcriptionCredentialId = NULL WHERE id = ?',
          [serialized, catalogModelId, rows[0].id],
        );
      } else {
        await manager.query('UPDATE user_settings_entity SET defaultCapabilityModels = ? WHERE id = ?', [serialized, rows[0].id]);
      }
    });
    if (preset.slot === 'embeddings') await this.notifyEmbeddingChanged();
  }

  private buildSlotClearUpdate(
    slot: CapabilityModelSlot,
    serialized: string,
    catalogModelId: string,
    rowId: string,
  ): { sql: string; params: unknown[]; clearedEmbedding: boolean } {
    if (slot === 'embeddings') {
      return {
        sql: 'UPDATE user_settings_entity SET defaultCapabilityModels = ?, embeddingModelId = CASE WHEN embeddingModelId = ? THEN NULL ELSE embeddingModelId END, embeddingCredentialId = CASE WHEN embeddingModelId = ? THEN NULL ELSE embeddingCredentialId END WHERE id = ?',
        params: [serialized, catalogModelId, catalogModelId, rowId],
        clearedEmbedding: true,
      };
    }
    if (slot === 'transcription') {
      return {
        sql: 'UPDATE user_settings_entity SET defaultCapabilityModels = ?, transcriptionModelId = CASE WHEN transcriptionModelId = ? THEN NULL ELSE transcriptionModelId END, transcriptionCredentialId = CASE WHEN transcriptionModelId = ? THEN NULL ELSE transcriptionCredentialId END WHERE id = ?',
        params: [serialized, catalogModelId, catalogModelId, rowId],
        clearedEmbedding: false,
      };
    }
    return {
      sql: 'UPDATE user_settings_entity SET defaultCapabilityModels = ? WHERE id = ?',
      params: [serialized, rowId],
      clearedEmbedding: false,
    };
  }

  private async applyClearedSlotRow(
    manager: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    slot: CapabilityModelSlot,
    catalogModelId: string,
  ): Promise<boolean> {
    const rows = (await manager.query(
      'SELECT id, defaultCapabilityModels, embeddingModelId, transcriptionModelId FROM user_settings_entity LIMIT 1',
    )) as Array<{ id: string; defaultCapabilityModels: string | null; embeddingModelId: string | null; transcriptionModelId: string | null }>;
    const row = rows[0];
    if (!row) return false;
    const defaults = this.parseDefaults(row.defaultCapabilityModels);
    const matchesDefault = defaults[slot]?.modelId === catalogModelId;
    const matchesLegacy = (slot === 'embeddings' ? row.embeddingModelId : slot === 'transcription' ? row.transcriptionModelId : null) === catalogModelId;
    if (!matchesDefault && !matchesLegacy) return false;
    if (matchesDefault) defaults[slot] = null;
    const update = this.buildSlotClearUpdate(slot, JSON.stringify(defaults), catalogModelId, row.id);
    await manager.query(update.sql, update.params);
    return update.clearedEmbedding;
  }

  private async clearDefaultSlotIfMatches(slot: CapabilityModelSlot, catalogModelId: string): Promise<void> {
    let clearedEmbedding = false;
    await runSerializedTransaction(this.dataSource, async (manager) => {
      clearedEmbedding = await this.applyClearedSlotRow(manager, slot, catalogModelId);
    });
    if (clearedEmbedding) await this.notifyEmbeddingChanged();
  }
}
