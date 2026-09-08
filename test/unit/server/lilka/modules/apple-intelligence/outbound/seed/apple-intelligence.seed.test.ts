import { beforeEach, describe, expect, it, mock } from 'bun:test';
import { Subject } from 'rxjs';
import { AppleIntelligenceSeed } from '@/server/lilka/apple-intelligence/outbound/seed/apple-intelligence.seed';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

const mockLogger = { info: mock(() => {}), warn: mock(() => {}), debug: mock(() => {}) } as any;

describe('AppleIntelligenceSeed', () => {
  const mockAvailabilityGuard = {
    isAvailable: mock(() => Promise.resolve(true)),
  } as any;
  const mockProcessManager = {
    getBaseUrl: mock(() => 'http://localhost:8080/v1'),
    listModels: mock(() =>
      Promise.resolve([
        {
          id: 'apple-foundationmodel',
          contextWindow: 4096,
          supportsTools: true,
          supportsStreaming: true,
        },
      ]),
    ),
  } as any;
  const mockQueryProviders = {
    execute: mock(() => Promise.resolve([])),
  } as any;
  const mockCreateProvider = {
    execute: mock(() =>
      Promise.resolve({
        id: 'provider-apple',
        name: ProviderName.APPLE_INTELLIGENCE,
        baseUrl: 'http://localhost:8080/v1',
      }),
    ),
  } as any;
  const mockUpdateProvider = {
    execute: mock(() => Promise.resolve(null)),
  } as any;
  const mockSyncModels = {
    execute: mock(() => Promise.resolve({ created: 1, removed: 0, deduplicated: 0 })),
  } as any;
  const mockQueryModelsByProvider = {
    execute: mock(() => Promise.resolve([{ id: 'model-1', name: 'apple-foundationmodel', contextWindow: null }])),
  } as any;
  const mockUpdateModel = { execute: mock(() => Promise.resolve({})) } as any;

  beforeEach(() => {
    mockLogger.info.mockClear();
    mockLogger.warn.mockClear();
    mockAvailabilityGuard.isAvailable.mockClear();
    mockProcessManager.getBaseUrl.mockClear();
    mockProcessManager.listModels.mockClear();
    mockQueryProviders.execute.mockClear();
    mockCreateProvider.execute.mockClear();
    mockUpdateProvider.execute.mockClear();
    mockSyncModels.execute.mockClear();
    mockQueryModelsByProvider.execute.mockClear();
    mockUpdateModel.execute.mockClear();

    mockAvailabilityGuard.isAvailable.mockResolvedValue(true);
    mockProcessManager.getBaseUrl.mockReturnValue('http://localhost:8080/v1');
    mockProcessManager.listModels.mockResolvedValue([
      {
        id: 'apple-foundationmodel',
        contextWindow: 4096,
        supportsTools: true,
        supportsStreaming: true,
      },
    ]);
    mockQueryProviders.execute.mockResolvedValue([]);
    mockCreateProvider.execute.mockResolvedValue({
      id: 'provider-apple',
      name: ProviderName.APPLE_INTELLIGENCE,
      baseUrl: 'http://localhost:8080/v1',
    });
    mockUpdateProvider.execute.mockResolvedValue(null);
    mockSyncModels.execute.mockResolvedValue({
      created: 1,
      removed: 0,
      deduplicated: 0,
    });
    mockQueryModelsByProvider.execute.mockResolvedValue([{ id: 'model-1', name: 'apple-foundationmodel', contextWindow: null }]);
    mockUpdateModel.execute.mockResolvedValue({});
  });

  function createSeed(host: any = { listening: true }) {
    return new AppleIntelligenceSeed(
      mockLogger,
      mockAvailabilityGuard,
      mockProcessManager,
      mockQueryProviders,
      mockCreateProvider,
      mockUpdateProvider,
      mockSyncModels,
      mockQueryModelsByProvider,
      mockUpdateModel,
      host,
    );
  }

  it('waits for HTTP readiness and starts only once after bootstrap', async () => {
    const ready = new Subject<void>();
    const seed = createSeed({ listening: false, listen$: ready });
    seed.onApplicationBootstrap();
    seed.onApplicationBootstrap();
    expect(mockAvailabilityGuard.isAvailable).not.toHaveBeenCalled();
    ready.next();
    ready.next();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockAvailabilityGuard.isAvailable).toHaveBeenCalledTimes(1);
    expect(mockCreateProvider.execute).toHaveBeenCalledTimes(1);
    seed.onModuleDestroy();
  });

  it('does not start a deferred seed after shutdown', async () => {
    const ready = new Subject<void>();
    const seed = createSeed({ listening: false, listen$: ready });
    seed.onApplicationBootstrap();
    seed.onModuleDestroy();
    ready.next();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockAvailabilityGuard.isAvailable).not.toHaveBeenCalled();
    expect(mockCreateProvider.execute).not.toHaveBeenCalled();
  });

  it('skips seeding when availability guard returns false', async () => {
    mockAvailabilityGuard.isAvailable.mockResolvedValue(false);

    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockCreateProvider.execute).not.toHaveBeenCalled();
    expect(mockSyncModels.execute).not.toHaveBeenCalled();
  });

  it('skips seeding when base URL is null', async () => {
    mockProcessManager.getBaseUrl.mockReturnValue(null);

    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockCreateProvider.execute).not.toHaveBeenCalled();
  });

  it('creates provider when it does not exist', async () => {
    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockCreateProvider.execute).toHaveBeenCalledWith({
      name: ProviderName.APPLE_INTELLIGENCE,
      baseUrl: 'http://localhost:8080/v1',
    });
  });

  it('does not create provider when it already exists', async () => {
    mockQueryProviders.execute.mockResolvedValue([
      {
        id: 'existing-apple',
        name: ProviderName.APPLE_INTELLIGENCE,
        baseUrl: 'http://localhost:8080/v1',
      },
    ]);

    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockCreateProvider.execute).not.toHaveBeenCalled();
  });

  it('syncs models discovered from the local Apple Intelligence endpoint', async () => {
    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockSyncModels.execute).toHaveBeenCalledWith('provider-apple', ['apple-foundationmodel']);
  });

  it('updates model with correct constraints', async () => {
    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockUpdateModel.execute).toHaveBeenCalledWith('model-1', {
      contextWindow: 4096,
      supportsTools: true,
      supportsStreaming: true,
    });
  });

  it('does not update model when model is not found after sync', async () => {
    mockQueryModelsByProvider.execute.mockResolvedValue([]);

    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockUpdateModel.execute).not.toHaveBeenCalled();
  });

  it('uses existing provider id for model sync when provider already exists', async () => {
    mockQueryProviders.execute.mockResolvedValue([
      {
        id: 'existing-id-123',
        name: ProviderName.APPLE_INTELLIGENCE,
        baseUrl: 'http://localhost:8080/v1',
      },
    ]);

    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockSyncModels.execute).toHaveBeenCalledWith('existing-id-123', ['apple-foundationmodel']);
  });

  it('updates an existing provider when apfel starts on a new dynamic port', async () => {
    mockQueryProviders.execute.mockResolvedValue([
      {
        id: 'existing-id-123',
        name: ProviderName.APPLE_INTELLIGENCE,
        baseUrl: 'http://localhost:8080/v1',
      },
    ]);
    mockProcessManager.getBaseUrl.mockReturnValue('http://localhost:8082/v1');
    mockUpdateProvider.execute.mockResolvedValue({
      id: 'existing-id-123',
      name: ProviderName.APPLE_INTELLIGENCE,
      baseUrl: 'http://localhost:8082/v1',
    });

    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockUpdateProvider.execute).toHaveBeenCalledWith({
      id: 'existing-id-123',
      baseUrl: 'http://localhost:8082/v1',
    });
  });

  it('renames the legacy model before synchronization to preserve agent references', async () => {
    mockQueryProviders.execute.mockResolvedValue([
      {
        id: 'existing-id-123',
        name: ProviderName.APPLE_INTELLIGENCE,
        baseUrl: 'http://localhost:8080/v1',
      },
    ]);
    mockQueryModelsByProvider.execute
      .mockResolvedValueOnce([{ id: 'legacy-model', name: ProviderName.APPLE_INTELLIGENCE }])
      .mockResolvedValueOnce([{ id: 'legacy-model', name: 'apple-foundationmodel' }]);

    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockUpdateModel.execute).toHaveBeenCalledWith('legacy-model', {
      name: 'apple-foundationmodel',
    });
  });

  it('does not synchronize when apfel does not return a model', async () => {
    mockProcessManager.listModels.mockResolvedValue([]);

    const seed = createSeed();
    await (seed as any).seedAsync();

    expect(mockSyncModels.execute).not.toHaveBeenCalled();
  });

  it('onApplicationBootstrap does not block and does not throw when isAvailable rejects', async () => {
    mockAvailabilityGuard.isAvailable.mockRejectedValueOnce(new Error('boom'));

    const seed = createSeed();

    expect(() => seed.onApplicationBootstrap()).not.toThrow();
    expect(mockCreateProvider.execute).not.toHaveBeenCalled();

    // dá tempo para a promise em background rejeitar e ser tratada via .catch()
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockLogger.warn).toHaveBeenCalledWith('Apple Intelligence seed failed: boom');
  });
});
