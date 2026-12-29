import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { DataSource } from 'typeorm';
import { LocalModelManagerService } from '@/server/lilka/models/application/services/local-model-manager.service';
import type { LocalOnnxRuntimeService } from '@/server/lilka/models/application/services/local-onnx-runtime.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ModelsRepositoryAdapter } from '@/server/lilka/models/outbound/adapters/models.repository.adapter';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { LILKA_SQLITE_ENTITIES } from '../../../../../shared/lilka-sqlite-test-db';
import { createPinoLoggerMock } from '../../../../../utils/logger.mock';

describe('LocalModelManagerService', () => {
  let db: DataSource;
  let modelsRepo: ModelsRepositoryAdapter;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    db = new DataSource({ type: 'sqlite', database: ':memory:', entities: [LILKA_SQLITE_ENTITIES], synchronize: true });
    await db.initialize();
    modelsRepo = new ModelsRepositoryAdapter(db.getRepository(ModelEntity), db.getRepository(ProviderEntity), createPinoLoggerMock() as never);
    await db.query(
      "INSERT INTO user_settings_entity (id, interfaceLanguage, defaultTimeout, chatTitleEnabled, chatTitleTriggerMessage, taskTitleEnabled, taskTitleTriggerMessage, resumeInterruptedTasks, fileViewPreset, onboardingCompleted, rateLimitSwitchPolicy) VALUES ('settings-1', 'en', 300000, 1, 1, 1, 1, 1, 'finder', 1, 'manual')",
    );
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    if (db?.isInitialized) await db.destroy();
  });

  it('lists ONNX and detected Ollama models, rejects unknown presets, and activates default slot on ONNX download completion', async () => {
    globalThis.fetch = mock(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.endsWith('/api/tags')) {
        return new Response(JSON.stringify({ models: [{ name: 'nomic-embed-text:latest' }] }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const installed = new Set<string>();
    const fakeOnnx = {
      getManifestEntry: async (id: string) =>
        installed.has(id)
          ? { modelName: 'Xenova/multilingual-e5-small', presetId: id, slot: 'embeddings', dimension: 384, installedAt: new Date().toISOString() }
          : null,
      isInstalled: async (id: string) => installed.has(id),
      getJobState: () => null,
      cancelDownload: () => undefined,
      deleteModel: async (preset: { id: string }) => {
        installed.delete(preset.id);
      },
      startDownload: (preset: { id: string }, onComplete?: () => Promise<void>) => {
        installed.add(preset.id);
        void onComplete?.();
        return { presetId: preset.id, downloading: false, stage: 'idle', progress: 100, receivedBytes: 10, totalBytes: 10, file: null, error: null };
      },
    } as unknown as LocalOnnxRuntimeService;

    const manager = new LocalModelManagerService(createPinoLoggerMock() as never, db, modelsRepo, fakeOnnx);
    let embeddingChangedCount = 0;
    manager.registerEmbeddingChangeListener(async () => {
      embeddingChangedCount++;
    });

    const catalog = await manager.listLocalModels('embeddings');
    expect(catalog.ollamaAvailable).toBe(true);
    expect(catalog.models.some((m) => m.id === 'onnx:Xenova/multilingual-e5-small' && !m.installed)).toBe(true);
    expect(catalog.models.some((m) => m.id === 'ollama:nomic-embed-text' && m.installed)).toBe(true);

    await expect(manager.downloadLocalModel({ presetId: 'bad:id' })).rejects.toThrow(/Unknown local model preset/i);

    await manager.downloadLocalModel({ presetId: 'onnx:Xenova/multilingual-e5-small', activateAsDefault: true });
    // Flush async onComplete microtasks
    await new Promise((resolve) => setTimeout(resolve, 40));

    const provider = await db.getRepository(ProviderEntity).findOneBy({ name: ProviderName.LOCAL_ONNX });
    expect(provider).toBeTruthy();
    const model = await db.getRepository(ModelEntity).findOne({ where: { provider: { id: provider!.id }, name: 'Xenova/multilingual-e5-small' } });
    expect(model).toBeTruthy();
    const [settings] = (await db.query("SELECT defaultCapabilityModels, embeddingModelId FROM user_settings_entity WHERE id = 'settings-1'")) as Array<{
      defaultCapabilityModels: string;
      embeddingModelId: string;
    }>;
    expect(settings.embeddingModelId).toBe(model!.id);
    expect(JSON.parse(settings.defaultCapabilityModels).embeddings.modelId).toBe(model!.id);
    expect(embeddingChangedCount).toBe(1);

    await manager.deleteLocalModel('onnx:Xenova/multilingual-e5-small');
    const [afterDelete] = (await db.query("SELECT defaultCapabilityModels, embeddingModelId FROM user_settings_entity WHERE id = 'settings-1'")) as Array<{
      defaultCapabilityModels: string;
      embeddingModelId: string | null;
    }>;
    expect(afterDelete.embeddingModelId).toBeNull();
    expect(embeddingChangedCount).toBe(2);
  });

  it('streams NDJSON progress during Ollama pull and activates the slot', async () => {
    const encoder = new TextEncoder();
    globalThis.fetch = mock(async (url: string | URL | Request) => {
      const target = String(url);
      if (target.endsWith('/api/tags')) {
        return new Response(JSON.stringify({ models: [] }), { status: 200 });
      }
      if (target.endsWith('/api/pull')) {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode(`${JSON.stringify({ status: 'downloading', completed: 50, total: 100 })}\n`));
            controller.enqueue(encoder.encode(`${JSON.stringify({ status: 'success', completed: 100, total: 100 })}\n`));
            controller.close();
          },
        });
        return new Response(body, { status: 200 });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const fakeOnnx = {
      getManifestEntry: async () => null,
      isInstalled: async () => false,
      getJobState: () => null,
    } as unknown as LocalOnnxRuntimeService;

    const manager = new LocalModelManagerService(createPinoLoggerMock() as never, db, modelsRepo, fakeOnnx);
    await manager.downloadLocalModel({ presetId: 'ollama:qwen2.5:1.5b', activateAsDefault: true });
    await new Promise((resolve) => setTimeout(resolve, 50));

    const [settings] = (await db.query("SELECT defaultCapabilityModels FROM user_settings_entity WHERE id = 'settings-1'")) as Array<{
      defaultCapabilityModels: string;
    }>;
    expect(JSON.parse(settings.defaultCapabilityModels).transcriptCleanup.modelId).toBeTruthy();
  });
});
