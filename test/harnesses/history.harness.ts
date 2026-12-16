import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { DataSource, DataSourceOptions } from 'typeorm';
import { ChronicleEntity } from '@/server/lilka/memories/domain/entities/chronicle.entity';
import { CurationBatchEntity } from '@/server/lilka/memories/domain/entities/curation-batch.entity';
import { HistoryCaptureCoverageEntity } from '@/server/lilka/memories/domain/entities/history-capture-coverage.entity';
import { HistoryCaptureSegmentEntity } from '@/server/lilka/memories/domain/entities/history-capture-segment.entity';
import { HistoryDeletionEntity } from '@/server/lilka/memories/domain/entities/history-deletion.entity';
import { HistorySettingEntity } from '@/server/lilka/memories/domain/entities/history-setting.entity';
import { HistorySourceEntity } from '@/server/lilka/memories/domain/entities/history-source.entity';
import { MemoryCurationWriteEntity } from '@/server/lilka/memories/domain/entities/memory-curation-write.entity';
import { HistoryPolicySchema } from '@/server/lilka/memories/domain/history.types';
import { CurationBatchService } from '@/server/lilka/memories/domain/services/curation-batch.service';
import { HistoryService } from '@/server/lilka/memories/domain/services/history.service';
import { HISTORY_CAPTURE_STATUS_TABLE } from '@/server/lilka/memories/domain/services/history-capture-status';
import { HistoryDeletionService } from '@/server/lilka/memories/domain/services/history-deletion.service';
import { HistoryPrivateStorageService } from '@/server/lilka/memories/domain/services/history-private-storage.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import type { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { createLilkaDbHarness, type LilkaDbHarness } from './lilka-server.harness';
import { createTempWorkspace, overrideProcessEnv, type TempWorkspace } from './temp-workspace';

export const HISTORY_ENTITIES = [
  ChronicleEntity,
  CurationBatchEntity,
  HistoryCaptureCoverageEntity,
  HistoryCaptureSegmentEntity,
  HistoryDeletionEntity,
  HistorySettingEntity,
  HistorySourceEntity,
  MemoryCurationWriteEntity,
  ProjectEntity,
  UserSettingsEntity,
] as const;

export interface HistoryHarnessOptions {
  /** Initial active principal UUID (defaults to a generated UUID). */
  principalId?: string;
  /** Use the full Lilka SQLite entity graph instead of the lightweight `HISTORY_ENTITIES` subset. */
  fullSchema?: boolean;
  /** Additional TypeORM entities to include alongside `HISTORY_ENTITIES` (ignored when `fullSchema: true`). */
  extraEntities?: Exclude<DataSourceOptions['entities'], undefined>;
  /** Create the `history_capture_status` table on boot (defaults to `true`). */
  includeCaptureStatusTable?: boolean;
  /** Store SQLite in a file inside the temp workspace instead of `:memory:`. */
  fileBacked?: boolean;
  /** Optional temp directory prefix. */
  prefix?: string;
}

export interface SeedHistorySourceInput extends Partial<HistorySourceEntity> {
  /** When provided, also persists the artifact through `HistoryPrivateStorageService.write`. */
  artifactContent?: unknown;
}

export interface HistoryHarness extends AsyncDisposable {
  readonly dataSource: DataSource;
  readonly workspace: TempWorkspace;
  readonly dataDir: string;
  readonly privateStorageRoot: string;
  readonly privateStorage: HistoryPrivateStorageService;
  readonly historyService: HistoryService;
  readonly deletionService: HistoryDeletionService;
  readonly curationBatchService: CurationBatchService;
  getPrincipal(): string;
  setPrincipal(principalId: string): void;
  principalStorageRoot(principalId?: string): string;
  seedSetting(overrides?: Partial<HistorySettingEntity>): Promise<HistorySettingEntity>;
  seedSource(overrides?: SeedHistorySourceInput): Promise<HistorySourceEntity>;
  seedProject(overrides?: Partial<ProjectEntity>): Promise<ProjectEntity>;
  reset(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Reusable SQLite + isolated `LILKA_DATA_DIR` / `computer-history` private storage
 * bootstrap for history capture, curation, and deletion integration suites.
 */
export async function createHistoryHarness(options: HistoryHarnessOptions = {}): Promise<HistoryHarness> {
  const workspace = createTempWorkspace(options.prefix ?? 'lilka-history-');
  const dataDir = workspace.mkdir('data');
  const privateStorageRoot = join(dataDir, 'computer-history');
  mkdirSync(privateStorageRoot, { recursive: true });

  const restoreEnv = overrideProcessEnv({
    LILKA_DATA_DIR: dataDir,
  });

  const extraEntitiesList = options.extraEntities ? (Array.isArray(options.extraEntities) ? options.extraEntities : Object.values(options.extraEntities)) : [];

  let dbHarness: LilkaDbHarness | null = null;
  try {
    dbHarness = await createLilkaDbHarness({
      fileBacked: options.fileBacked,
      entities: options.fullSchema ? undefined : [...HISTORY_ENTITIES, ...extraEntitiesList],
      prefix: options.prefix ? `${options.prefix}-db` : 'lilka-history-db',
    });

    if (options.includeCaptureStatusTable !== false) {
      await dbHarness.dataSource.query(HISTORY_CAPTURE_STATUS_TABLE);
    }
  } catch (error) {
    await dbHarness?.close().catch(() => undefined);
    restoreEnv();
    workspace.cleanup();
    throw error;
  }

  let activePrincipalId = options.principalId ?? randomUUID();

  const settingsUseCaseStub: Pick<GetOrCreateDefaultUserSettingsUseCase, 'execute'> = {
    execute: async () =>
      Object.assign(new UserSettingsEntity(), {
        id: activePrincipalId,
        activeAccountId: activePrincipalId,
        modelPreferences: [],
      }),
  };

  const privateStorage = new HistoryPrivateStorageService();
  const historyService = new HistoryService(dbHarness.dataSource, settingsUseCaseStub as GetOrCreateDefaultUserSettingsUseCase, privateStorage);
  const deletionService = new HistoryDeletionService(dbHarness.dataSource, historyService, privateStorage);
  const curationBatchService = new CurationBatchService(dbHarness.dataSource);

  const dataSource = dbHarness.dataSource;

  const seedSetting = async (overrides: Partial<HistorySettingEntity> = {}): Promise<HistorySettingEntity> => {
    const repo = dataSource.getRepository(HistorySettingEntity);
    const principalId = overrides.principalId ?? activePrincipalId;
    const scopeType = overrides.scopeType ?? 'user';
    const scopeId = overrides.scopeId ?? principalId;
    return repo.save(
      repo.create({
        principalId,
        scopeType,
        scopeId,
        deviceId: overrides.deviceId ?? randomUUID(),
        chroniclesEnabled: overrides.chroniclesEnabled ?? false,
        trainingDataConsent: overrides.trainingDataConsent ?? true,
        trainingDataConsentUpdatedAt: overrides.trainingDataConsentUpdatedAt ?? null,
        policy: overrides.policy ?? HistoryPolicySchema.parse({ enabled: true }),
        rules: overrides.rules ?? [],
        version: overrides.version ?? 1,
        enabledAfter: overrides.enabledAfter ?? new Date(),
        lastProcessedAt: overrides.lastProcessedAt ?? null,
        captureState: overrides.captureState ?? null,
        lastCaptureAt: overrides.lastCaptureAt ?? null,
        ...overrides,
      }),
    );
  };

  const seedSource = async (overrides: SeedHistorySourceInput = {}): Promise<HistorySourceEntity> => {
    const { artifactContent, ...entityOverrides } = overrides;
    const principalId = entityOverrides.principalId ?? activePrincipalId;
    const textPath = entityOverrides.textPath ?? `${randomUUID()}.events.json`;
    const serialized = artifactContent !== undefined ? JSON.stringify(artifactContent) : '';
    const hash =
      entityOverrides.hash ??
      createHash('sha256')
        .update(serialized || textPath)
        .digest('hex');
    const byteSize = entityOverrides.byteSize ?? (serialized ? Buffer.byteLength(serialized) : 16);

    if (artifactContent !== undefined) {
      await privateStorage.write(principalId, textPath, artifactContent);
    }

    const repo = dataSource.getRepository(HistorySourceEntity);
    return repo.save(
      repo.create({
        principalId,
        deviceId: entityOverrides.deviceId ?? randomUUID(),
        sourceKey: entityOverrides.sourceKey ?? randomUUID(),
        kind: entityOverrides.kind ?? 'computer-history',
        projectId: entityOverrides.projectId ?? null,
        policyVersion: entityOverrides.policyVersion ?? 1,
        hash,
        observedAt: entityOverrides.observedAt ?? new Date(),
        localDate: entityOverrides.localDate ?? '2026-09-07',
        textPath,
        screenshotPath: entityOverrides.screenshotPath ?? null,
        byteSize,
        screenshotBytes: entityOverrides.screenshotBytes ?? 0,
        state: entityOverrides.state ?? 'available',
        ...entityOverrides,
      }),
    );
  };

  const seedProject = async (overrides: Partial<ProjectEntity> = {}): Promise<ProjectEntity> => {
    const repo = dataSource.getRepository(ProjectEntity);
    return repo.save(
      repo.create({
        name: overrides.name ?? `History Project ${randomUUID().slice(0, 8)}`,
        ownerId: overrides.ownerId ?? activePrincipalId,
        localFolderPath: overrides.localFolderPath ?? workspace.mkdir(`projects/${randomUUID().slice(0, 8)}`),
        visibility: overrides.visibility ?? ProjectVisibility.PRIVATE,
        ...overrides,
      }),
    );
  };

  const reset = async (): Promise<void> => {
    await dbHarness!.reset();
    const hasStatusTable = (await dataSource.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'history_capture_status'")) as Array<{
      name: string;
    }>;
    if (hasStatusTable.length > 0) {
      await dataSource.query('DELETE FROM history_capture_status');
    }
    rmSync(privateStorageRoot, { recursive: true, force: true });
    mkdirSync(privateStorageRoot, { recursive: true });
  };

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    try {
      await dbHarness?.close();
    } finally {
      restoreEnv();
      workspace.cleanup();
    }
  };

  return {
    dataSource,
    workspace,
    dataDir,
    privateStorageRoot,
    privateStorage,
    historyService,
    deletionService,
    curationBatchService,
    getPrincipal: () => activePrincipalId,
    setPrincipal(principalId: string) {
      activePrincipalId = principalId;
    },
    principalStorageRoot(principalId = activePrincipalId) {
      return join(privateStorageRoot, principalId);
    },
    seedSetting,
    seedSource,
    seedProject,
    reset,
    close,
    [Symbol.asyncDispose]: close,
  };
}
