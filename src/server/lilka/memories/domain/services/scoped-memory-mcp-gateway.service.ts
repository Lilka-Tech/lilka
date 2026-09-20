import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, dirname, join, relative } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Ajv from 'ajv';
import Ajv2020 from 'ajv/dist/2020';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { z } from 'zod';
import { type HarnessDirectoryEntry, harnessFilesystemIo } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { parsePortableMarkdown } from '@/server/shared/portable/portable-markdown';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryBackendKind, MemoryRuntimeStatus, type MemoryStoreBinding, type MemoryStoreScope, MemoryStoreScopeType } from '../memory-runtime.types';
import { checkpointNamespace } from './checkpoint-namespace';
import { type CheckpointInspection, inspectCheckpointAncestry } from './git-checkpoint-inspection';
import { checkpointHead, checkpointObjectReader } from './git-checkpoint-reader';
import { MemoryMcpToolPolicyService, type MemoryToolAccess } from './memory-mcp-tool-policy.service';
import { verifyMemoryProcessExit } from './memory-process-exit';
import { isolateMemoryProcess } from './memory-process-isolation';
import { memoryRecordAbsent } from './memory-record-absence';
import { type InstalledMemoryRuntime, MemoryRuntimeInstallService } from './memory-runtime-install.service';
import { MemoryStoreLifecycleService, type StoreLifecycleBinding } from './memory-store-lifecycle.service';
import { MemoryStoreOperationQueue } from './memory-store-operation-queue';
import { MemoryStorePathService } from './memory-store-path.service';
import { normalizeMemPalaceName } from './mempalace-drawer-id';
import { forgetMemPalaceWalEntries } from './mempalace-wal-forgetting';
import { readOperationalSqliteSnapshot } from './operational-sqlite-snapshot';
import { prepareOperationalForgetting } from './prepare-operational-forgetting';
import { reconcileProjectMemoryText } from './project-memory-text-bridge';

export type MemoryMcpToolDescriptor = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  access: MemoryToolAccess;
};

type ActiveMemoryClient = {
  client: Client;
  transport: StdioClientTransport;
  processId: number;
  binding: MemoryStoreBinding;
};

export class MemoryProviderArgumentsError extends Error {}

export type ProjectMemoryBridgeResult = {
  files: number;
  mode: 'stopped-store-bridge';
  portableRoot: string;
};

@Injectable()
export class ScopedMemoryMcpGateway implements OnModuleDestroy, OnModuleInit {
  private static readonly INITIAL_RESTORE_MARKER = '.portable-memory-initial-restore';
  private readonly clients = new Map<string, ActiveMemoryClient>();
  private readonly connecting = new Map<string, Promise<ActiveMemoryClient>>();
  private readonly connectionControllers = new Map<string, AbortController>();
  private readonly unverifiedExits = new Map<string, number>();
  private shuttingDown = false;
  private readonly operations = new MemoryStoreOperationQueue();
  private readonly stoppedStores = new Set<string>();

  constructor(
    @InjectPinoLogger(ScopedMemoryMcpGateway.name) private readonly logger: PinoLogger,
    private readonly paths: MemoryStorePathService,
    private readonly runtimes: MemoryRuntimeInstallService,
    private readonly policy: MemoryMcpToolPolicyService,
    @Optional() @InjectRepository(ProjectEntity) private readonly projects?: Repository<ProjectEntity>,
    private readonly lifecycle?: MemoryStoreLifecycleService,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const project of (await this.projects?.find({ select: { id: true, localFolderPath: true } })) ?? []) {
      if (!project.localFolderPath) continue;
      try {
        const dataDir = this.paths.resolveDataDir({
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: MemoryStoreScopeType.PROJECT, id: project.id },
          project,
        });
        const directory = await this.safeStat(dirname(dirname(dataDir)), basename(dirname(dataDir))).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        if (directory?.directory && !directory.symbolic) await this.ignoreRuntimeProjectMemoryArtifacts(dataDir);
      } catch (error) {
        this.logger.warn?.(
          { projectId: project.id, error: error instanceof Error ? error.message : String(error) },
          'Could not prepare shared project memory store',
        );
      }
    }
  }

  /** Automatic context retrieval must not create a store just to discover it is empty. */
  async hasStore(input: Parameters<MemoryStorePathService['resolveDataDir']>[0]): Promise<boolean> {
    const dataDir = this.paths.resolveDataDir(input);
    const marker = input.backend === MemoryBackendKind.OPERATIONAL ? join(dataDir, 'config.toml') : dataDir;
    try {
      const existing = await this.safeStat(dirname(marker), basename(marker));
      return !existing.symbolic && (input.backend === MemoryBackendKind.OPERATIONAL ? existing.file : existing.directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  /** Runtime stores are always local and rebuildable. Portable Markdown lives
   * under the selected portable root and never shares this directory. */
  private async ignoreRuntimeProjectMemoryArtifacts(dataDir: string): Promise<void> {
    await harnessFilesystemIo(
      dirname(dataDir),
      '.gitignore',
      'write',
      ['# Live memory runtime stores are local and rebuildable.', '/ai-memory/', '/mempalace/', '*-wal', '*-shm', '*.db-journal', 'logs/', 'tmp/', ''].join(
        '\n',
      ),
      true,
    );
  }

  private safeStat(root: string, relative: string): Promise<{ file: boolean; directory: boolean; symbolic: boolean }> {
    return harnessFilesystemIo(root, relative, 'stat');
  }

  /** Source-of-truth text, relative to the backend's data dir, that is exported
   * to the shared Git-tracked location. Binary/derived indexes are excluded. */
  private sharedSourcePaths(backend: MemoryBackendKind): { dir: string; file: string }[] {
    return backend === MemoryBackendKind.OPERATIONAL
      ? [{ dir: 'wiki', file: '.md' }] // ai-memory: markdown wiki is the source of truth (SQLite is a rebuildable index)
      : [{ dir: '.mempalace/wal', file: '.jsonl' }]; // mempalace: append-only write log replays the store
  }

  private sharedExportRoot(input: Parameters<MemoryStorePathService['resolveDataDir']>[0]): string {
    const wiki = this.paths.resolvePortableWikiRoot(input);
    if (!wiki) throw new Error('Only project memory has a portable root');
    return input.backend === MemoryBackendKind.OPERATIONAL ? wiki : join(wiki, 'investigative');
  }

  /** Export a project store's source-of-truth text into the shared Git-tracked
   * location. Runs under the exclusive stopped-store lease so the export is a
   * consistent point-in-time copy while the provider process is not writing. */
  async exportProjectMemory(
    input: Parameters<MemoryStorePathService['resolveDataDir']>[0],
    authorize: () => Promise<void> = async () => {},
  ): Promise<ProjectMemoryBridgeResult> {
    if (input.scope.type !== MemoryStoreScopeType.PROJECT) throw new Error('Only project memory is shared');
    return this.withStoppedStore(input, authorize, async (dataDir) => {
      if (await this.initialRestorePending(dataDir))
        throw new Error('Project memory restoration is incomplete; import the shared memory again before exporting');
      const exportRoot = this.sharedExportRoot(input);
      if (input.backend === MemoryBackendKind.OPERATIONAL) {
        const files = await reconcileProjectMemoryText({
          dataDir,
          portableRoot: exportRoot,
          owner: input.scope.id,
          direction: 'export',
          reindex: async () => {},
        });
        return { files, mode: 'stopped-store-bridge' as const, portableRoot: exportRoot };
      }
      let files = 0;
      for (const source of this.sharedSourcePaths(input.backend)) {
        files += await this.copyTextTree(dataDir, source.dir, exportRoot, source.file, dirname(exportRoot), source.dir);
      }
      const result = { files, mode: 'stopped-store-bridge' as const, portableRoot: exportRoot };
      this.logger.info({ backend: input.backend, projectId: input.scope.id, ...result }, 'Exported project memory through the stopped-store bridge');
      return result;
    });
  }

  /** Restore a fresh store with provider reindex, or apply changed pages through
   * provider operations in an existing store to retain its DB-only history.
   * The application stays running; the scoped provider is managed by this lease. */
  async importProjectMemory(input: Parameters<MemoryStorePathService['resolveDataDir']>[0]): Promise<ProjectMemoryBridgeResult> {
    if (input.scope.type !== MemoryStoreScopeType.PROJECT) throw new Error('Only project memory is shared');
    const exportRoot = this.sharedExportRoot(input);
    const result = (files: number): ProjectMemoryBridgeResult => ({ files, mode: 'stopped-store-bridge', portableRoot: exportRoot });
    const dataDir = this.paths.resolveDataDir(input);
    let exportExists: boolean;
    try {
      const stat = await this.safeStat(dirname(exportRoot), basename(exportRoot));
      exportExists = stat.directory && !stat.symbolic;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return result(0);
      throw error;
    }
    if (!exportExists) return result(0);
    if (input.backend === MemoryBackendKind.OPERATIONAL) {
      const files = await harnessFilesystemIo<HarnessDirectoryEntry[]>(exportRoot, '', 'list');
      if (!files.length) return result(0);
      return this.withStoreExclusive(input, async () => {
        const runtime = this.runtimes.resolveInstalled(input.backend);
        if (!runtime) throw new Error('Operational memory runtime is not installed');
        const existingStore = await this.hasStore(input);
        await harnessFilesystemIo(dataDir, 'root', 'ensurePrivateRoot');
        const restoringFreshStore = !existingStore || (await this.initialRestorePending(dataDir));
        if (restoringFreshStore) await harnessFilesystemIo(dataDir, ScopedMemoryMcpGateway.INITIAL_RESTORE_MARKER, 'write', 'fresh-restore\n');
        await this.ensureAiMemoryInitialized(runtime, dataDir, new AbortController().signal);
        if (!restoringFreshStore) {
          const count = await reconcileProjectMemoryText({
            dataDir,
            portableRoot: exportRoot,
            owner: input.scope.id,
            direction: 'import',
            reindex: async () => {},
            applyToRuntime: async (changes) => {
              try {
                for (const change of changes) {
                  if (change.path.endsWith('/_meta.md')) continue;
                  const parts = change.path.split('/');
                  if (parts.length < 3) throw new Error('Unsupported project memory page namespace');
                  const path = parts.slice(2).join('/');
                  if (change.value === undefined) {
                    await this.callTool({ ...input, access: ['forget'], name: 'memory_delete_page', args: { path } });
                    continue;
                  }
                  const page = parsePortableMarkdown(change.value, z.record(z.string(), z.unknown()));
                  await this.callTool({
                    ...input,
                    access: ['write'],
                    name: 'memory_write_page',
                    args: {
                      path,
                      body: page.body,
                      ...Object.fromEntries(
                        ['tier', 'tags', 'pinned', 'expires_at'].flatMap((key) => (page.attributes[key] === undefined ? [] : [[key, page.attributes[key]]])),
                      ),
                    },
                  });
                }
              } finally {
                await this.disconnect(this.paths.processKey(input));
              }
            },
          });
          return result(count);
        }
        return this.withStoppedStore(
          input,
          async () => {},
          async () => {
            // This marker was created before this store could serve any user operation.
            // An interrupted initial rebuild has no pre-existing DB-only user state.
            for (const file of ['memory.sqlite', 'memory.sqlite-wal', 'memory.sqlite-shm']) await harnessFilesystemIo(dataDir, `db/${file}`, 'remove');
            await harnessFilesystemIo(dataDir, '.portable-memory-reindex-pending', 'write', '[]');
            const count = await reconcileProjectMemoryText({
              dataDir,
              portableRoot: exportRoot,
              owner: input.scope.id,
              direction: 'import',
              reindex: () => this.run(isolateMemoryProcess(runtime, dataDir, ['--data-dir', dataDir, 'reindex']), new AbortController().signal),
            });
            await harnessFilesystemIo(dataDir, ScopedMemoryMcpGateway.INITIAL_RESTORE_MARKER, 'remove');
            return result(count);
          },
        );
      });
    }
    if (await this.hasStore(input)) return result(0);
    await harnessFilesystemIo(dataDir, 'root', 'ensurePrivateRoot');
    let files = 0;
    for (const source of this.sharedSourcePaths(input.backend)) {
      files += await this.copyTextTree(exportRoot, source.dir, dataDir, source.file, dirname(dataDir), source.dir, undefined);
    }
    const imported = result(files);
    this.logger.info({ backend: input.backend, projectId: input.scope.id, ...imported }, 'Imported project memory through the stopped-store bridge');
    return imported;
  }

  /** Recursively copy files with the given extension from `<srcRoot>/<subdir>`
   * into `<destRoot>/<subdir>`, using only directory-relative native I/O so the
   * copy cannot escape either root via symlink or traversal. `memoryRoot` is a
   * known-existing ancestor (`.lilka/memory`) used to create `destRoot`. Bounded
   * by per-file size and total file count to stay safe under the store lease. */
  private async copyTextTree(
    srcRoot: string,
    subdir: string,
    destRoot: string,
    extension: string,
    memoryRoot: string,
    destinationSubdir = subdir,
    excludedSubtree?: string,
  ): Promise<number> {
    const MaxFileBytes = 4 * 1024 * 1024;
    const MaxFiles = 10_000;
    let destReady = false;
    let total = 0;
    const ensureDest = async () => {
      if (destReady) return;
      await harnessFilesystemIo(memoryRoot, relative(memoryRoot, destRoot), 'mkdir');
      destReady = true;
    };
    const walk = async (rel: string): Promise<number> => {
      let entries: HarnessDirectoryEntry[];
      try {
        entries = await harnessFilesystemIo<HarnessDirectoryEntry[]>(srcRoot, rel, 'list');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
        throw error;
      }
      let copied = 0;
      for (const entry of entries) {
        if (entry.symbolic) continue; // never follow symlinks out of the confined root
        const childRelative = rel ? `${rel}/${entry.name}` : entry.name;
        if (excludedSubtree && (childRelative === excludedSubtree || childRelative.startsWith(`${excludedSubtree}/`))) continue;
        if (entry.directory) {
          copied += await walk(childRelative);
        } else if (entry.file && entry.name.endsWith(extension)) {
          if (total >= MaxFiles) throw new Error(`Shared memory copy exceeded ${MaxFiles} files`);
          await ensureDest();
          const body = await harnessFilesystemIo<string>(srcRoot, childRelative, 'readBounded', String(MaxFileBytes));
          // immutable=false: re-export/re-import overwrites changed content.
          const suffix = subdir ? childRelative.slice(subdir.length).replace(/^\//, '') : childRelative;
          const destination = destinationSubdir ? `${destinationSubdir}/${suffix}` : suffix;
          await harnessFilesystemIo(destRoot, destination, 'write', body, false);
          copied += 1;
          total += 1;
        }
      }
      return copied;
    };
    return walk(subdir);
  }

  private async observeInvestigativeStore(binding: StoreLifecycleBinding): Promise<void> {
    if (!this.lifecycle || binding.backend !== MemoryBackendKind.INVESTIGATIVE) return;
    const probe = async (root: string, relative: string) =>
      this.safeStat(root, relative).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
    const root = await probe(dirname(binding.dataDir), basename(binding.dataDir));
    if (root && (!root.directory || root.symbolic)) throw new Error('Unsafe memory store root');
    const database = root ? await probe(binding.dataDir, 'chroma.sqlite3') : null;
    if (database && (!database.file || database.symbolic)) throw new Error('Unsafe memory store database');
    const state = await this.lifecycle.observe(binding, { rootExists: !!root, databaseExists: !!database });
    if (state === 'missing') throw new Error('Memory store database missing; reconciliation required');
  }

  async listTools(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
    access: readonly MemoryToolAccess[];
  }): Promise<MemoryMcpToolDescriptor[]> {
    return this.withStoreExclusive(input, async () => {
      const active = await this.connect(input);
      const response = await active.client.listTools(undefined, { timeout: 30_000 });
      return this.policy.filter(input.backend, response.tools ?? [], input.access).map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: (tool.inputSchema ?? { type: 'object', properties: {} }) as Record<string, unknown>,
        access: this.policy.require(input.backend, tool.name, input.access),
      }));
    });
  }

  /** Lilka-owned lifecycle metadata, explicitly distinct from provider search results. */
  async initializationState(input: Parameters<MemoryStorePathService['resolveDataDir']>[0]) {
    if (!this.lifecycle || input.backend !== MemoryBackendKind.INVESTIGATIVE) return null;
    return this.withStoreExclusive(input, async () => {
      const binding = { ...input, dataDir: this.paths.resolveDataDir(input) };
      await this.observeInvestigativeStore(binding);
      return this.lifecycle!.read(binding);
    });
  }

  withStoreExclusive<T>(input: { backend: MemoryBackendKind; scope: MemoryStoreScope }, work: () => Promise<T>): Promise<T> {
    return this.operations.run(JSON.stringify([input.backend, input.scope.type, input.scope.id]), work);
  }

  /** Internal maintenance boundary, never exposed as an agent tool. Unlike the
   * reentrant operation lock, this also prohibits reconnecting from the callback.
   * Authorization is refreshed after waiting and after the process has exited. */
  withStoppedStore<T>(
    input: Parameters<MemoryStorePathService['resolveDataDir']>[0],
    authorize: () => Promise<void>,
    work: (dataDir: string) => Promise<T>,
  ): Promise<T> {
    const target = { ...input, scope: { ...input.scope }, project: input.project ? { ...input.project } : input.project };
    return this.withStoreExclusive(target, async () => {
      if (this.shuttingDown) throw new Error('Memory runtime gateway is shutting down');
      const key = this.paths.processKey(target);
      if (this.stoppedStores.has(key)) throw new Error('Memory store maintenance is already active');
      this.stoppedStores.add(key);
      try {
        await authorize();
        const dataDir = this.paths.resolveDataDir(target);
        await this.disconnect(key);
        await authorize();
        if (this.shuttingDown) throw new Error('Memory runtime gateway is shutting down');
        if (this.paths.resolveDataDir(target) !== dataDir) throw new Error('Memory store location changed during maintenance');
        // Do not create a store, install a runtime, or acquire a connection for
        // maintenance. The callback must use directory-relative native I/O.
        if (!(await this.hasStore(target))) throw new Error('Memory store is unavailable for maintenance');
        await authorize();
        if (this.shuttingDown) throw new Error('Memory runtime gateway is shutting down');
        if (this.paths.resolveDataDir(target) !== dataDir) throw new Error('Memory store location changed during maintenance');
        return await work(dataDir);
      } finally {
        this.stoppedStores.delete(key);
      }
    });
  }

  /** Internal positive-residue diagnostic. Bounded manifest discovery binds the
   * namespace to the authorized owner. Unsupported layouts remain inconclusive. */
  async inspectOperationalCheckpoint(
    initialInput: Parameters<MemoryStorePathService['resolveDataDir']>[0],
    record: { path: string; body: string },
    authorize: () => Promise<void>,
  ): Promise<CheckpointInspection> {
    let input: Parameters<MemoryStorePathService['resolveDataDir']>[0] = initialInput;

    input = { ...input, scope: { ...input.scope }, project: input.project ? { ...input.project } : input.project };
    if (input.backend !== MemoryBackendKind.OPERATIONAL) throw new Error('Unsupported checkpoint backend');
    const target = { ...record };
    const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
    if (
      !uuid.test(input.scope.id) ||
      !target.path.endsWith('.md') ||
      target.path.split('/').length > 30 ||
      !target.body ||
      target.body.length > 100_000 ||
      // biome-ignore lint/suspicious/noControlCharactersInRegex: Explicit control-byte rejection is part of the path/text safety boundary.
      target.path.split('/').some((part) => !part || part.length > 1024 || part === '.' || part === '..' || /[\\\x00-\x1f]/.test(part))
    ) {
      throw new Error('Invalid checkpoint record locator');
    }
    return this.withStoppedStore(input, authorize, async (dataDir) => {
      const unknown: CheckpointInspection = { state: 'unknown', commits: 0, objects: 0 };
      if (this.runtimes.resolveInstalled(input.backend)?.version !== '2.0.3') return unknown;
      const wiki = join(dataDir, 'wiki');
      const captured = target;
      try {
        const target = { ...captured, ...(await checkpointNamespace(wiki, input.scope.id, authorize)) };
        const namespace = `${target.workspaceDirectory}/${target.ownerDirectory}`;
        const verify = async () => {
          await authorize();
          const workspace = await harnessFilesystemIo<string>(wiki, `${target.workspaceDirectory}/_meta.md`, 'readBounded', '1024');
          await authorize();
          const owner = await harnessFilesystemIo<string>(wiki, `${namespace}/_meta.md`, 'readBounded', '1024');
          await authorize();
          if (workspace !== '---\nworkspace: lilka\ntype: Scope Manifest\n---\n' || owner !== `---\nproject: ${input.scope.id}\ntype: Scope Manifest\n---\n`)
            throw new Error('Checkpoint namespace cannot be verified');
        };
        await verify();
        const head = await checkpointHead(wiki, authorize);
        const result = await inspectCheckpointAncestry({
          head,
          path: [target.workspaceDirectory, target.ownerDirectory, ...target.path.split('/')],
          expectedBody: target.body,
          readObject: checkpointObjectReader(wiki),
          authorize,
        });
        await verify();
        const finalNamespace = await checkpointNamespace(wiki, input.scope.id, authorize);
        if (finalNamespace.workspaceDirectory !== target.workspaceDirectory || finalNamespace.ownerDirectory !== target.ownerDirectory) {
          throw new Error('Checkpoint namespace changed');
        }
        return result;
      } catch {
        await authorize();
        return unknown;
      }
    });
  }

  /** Internal selective SQL maintenance. The caller must durably reserve the
   * hashes before publication and reconcile that intent after an unknown result.
   * Git, backups and other residual locations are not erased by this operation. */
  async forgetOperationalHistoricalSql(
    initialInput: Parameters<MemoryStorePathService['resolveDataDir']>[0],
    record: { path: string; expectedBody: string },
    authorize: () => Promise<void>,
    persistIntent: (intent: { beforeHash: string; afterHash: string; removedPageIds: string[] }) => Promise<void>,
  ) {
    let input: Parameters<MemoryStorePathService['resolveDataDir']>[0] = initialInput;

    input = { ...input, scope: { ...input.scope }, project: input.project ? { ...input.project } : input.project };
    const target = { ...record };
    if (input.backend !== MemoryBackendKind.OPERATIONAL || typeof persistIntent !== 'function') throw new Error('Invalid SQL maintenance request');
    return this.withStoppedStore(input, authorize, async (root) => {
      if (this.runtimes.resolveInstalled(input.backend)?.version !== '2.0.3') throw new Error('Unsupported SQL maintenance runtime');
      const before = await readOperationalSqliteSnapshot(root, authorize);
      const prepared = await prepareOperationalForgetting(before, { ...target, ownerId: input.scope.id }, authorize);
      if (!prepared.removedPageIds.length) return { removedPageIds: [] as string[], published: false };
      const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
      const intent = { beforeHash: hash(before), afterHash: hash(prepared.replacement), removedPageIds: [...prepared.removedPageIds] };
      await persistIntent({ ...intent, removedPageIds: [...intent.removedPageIds] });
      await authorize();
      try {
        await harnessFilesystemIo(
          root,
          'db/memory.sqlite',
          'replaceOperationalSqliteSnapshot',
          JSON.stringify({ expected: before.toString('hex'), replacement: prepared.replacement.toString('hex') }),
        );
      } catch {
        // Publication may have succeeded before a sync/transport failure. Only
        // exact fresh bytes can reconcile it; never blindly repeat the write.
        const observed = await readOperationalSqliteSnapshot(root, authorize);
        if (hash(observed) !== intent.afterHash) throw new Error('SQL maintenance publication requires reconciliation');
      }
      const after = await readOperationalSqliteSnapshot(root, authorize);
      if (hash(after) !== intent.afterHash) throw new Error('SQL maintenance result changed');
      await authorize();
      return { removedPageIds: intent.removedPageIds, published: true };
    });
  }

  /** Reconcile durable publication while the provider remains stopped. Never
   * expose raw SQL contents to the saga; only its exact authenticated hash. */
  async reconcileOperationalHistoricalSql<T>(
    initialInput: Parameters<MemoryStorePathService['resolveDataDir']>[0],
    authorize: () => Promise<void>,
    reconcile: (observedHash: string) => Promise<T>,
  ): Promise<T> {
    let input: Parameters<MemoryStorePathService['resolveDataDir']>[0] = initialInput;

    input = { ...input, scope: { ...input.scope }, project: input.project ? { ...input.project } : input.project };
    if (input.backend !== MemoryBackendKind.OPERATIONAL || typeof reconcile !== 'function') throw new Error('Invalid SQL reconciliation request');
    return this.withStoppedStore(input, authorize, async (root) => {
      if (this.runtimes.resolveInstalled(input.backend)?.version !== '2.0.3') throw new Error('Unsupported SQL maintenance runtime');
      const snapshot = await readOperationalSqliteSnapshot(root, authorize);
      await authorize();
      const result = await reconcile(createHash('sha256').update(snapshot).digest('hex'));
      await authorize();
      return result;
    });
  }

  /** Narrow physical cleanup of the pinned audit file, not store erasure. */
  async forgetInvestigativeWal(
    input: Parameters<MemoryStorePathService['resolveDataDir']>[0],
    drawerId: string,
    authorize: () => Promise<void>,
  ): Promise<void> {
    if (input.backend !== MemoryBackendKind.INVESTIGATIVE) throw new Error('Unsupported WAL backend');
    await this.withStoppedStore(input, authorize, async (dataDir) => {
      if (this.runtimes.resolveInstalled(input.backend)?.version !== '3.9.0') throw new Error('Unsupported WAL runtime version');
      const relative = '.mempalace/wal/write_log.jsonl';
      let body: string;
      try {
        body = await harnessFilesystemIo<string>(dataDir, relative, 'readBounded', String(8 * 1024 * 1024));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
      }
      const filtered = forgetMemPalaceWalEntries(body, [drawerId]);
      await authorize();
      if (filtered.removed) await harnessFilesystemIo(dataDir, relative, 'replaceChecked', JSON.stringify({ expected: body, replacement: filtered.body }));
      const verified = await harnessFilesystemIo<string>(dataDir, relative, 'readBounded', String(8 * 1024 * 1024));
      if (forgetMemPalaceWalEntries(verified, [drawerId]).removed) throw new Error('WAL cleanup requires reconciliation');
      await authorize();
    });
  }

  /** Read-only schema preflight before a curation write intent is persisted. */
  async validateWrite(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
    name: string;
    args?: Record<string, unknown>;
  }): Promise<void> {
    return this.validateOperation(input, 'write');
  }

  async validateRead(input: Parameters<ScopedMemoryMcpGateway['validateWrite']>[0]): Promise<void> {
    return this.validateOperation(input, 'read');
  }

  private async validateOperation(input: Parameters<ScopedMemoryMcpGateway['validateWrite']>[0], access: 'read' | 'write'): Promise<void> {
    this.policy.require(input.backend, input.name, [access]);
    // MemPalace 3.9.0 config.sanitize_name has a stricter semantic contract
    // than its MCP schema. Reject before recording an uncertain write intent.
    if (input.backend === MemoryBackendKind.INVESTIGATIVE && input.name === 'mempalace_add_drawer') {
      for (const field of ['wing', 'room'] as const) {
        const value = input.args?.[field];
        try {
          normalizeMemPalaceName(typeof value === 'string' ? value : '');
        } catch {
          throw new MemoryProviderArgumentsError(
            `Invalid memory provider arguments: ${field} must be a name of at most 128 characters, starting and ending with a letter or number; internal spaces, underscores, periods, apostrophes and hyphens are allowed, but not consecutive periods`,
          );
        }
      }
    }
    if (
      input.backend === MemoryBackendKind.OPERATIONAL &&
      input.name === 'memory_read_page' &&
      !['path', 'query'].some((key) => typeof input.args?.[key] === 'string' && (input.args[key] as string).trim().length > 0)
    ) {
      throw new MemoryProviderArgumentsError(
        'Invalid memory provider arguments: memory_read_page requires a nonempty path or query inside arguments; consult its operation schema before retrying',
      );
    }
    const tools = await this.listTools({ ...input, access: [access] });
    const tool = tools.find((candidate) => candidate.name === input.name);
    if (!tool) throw new Error(`Memory provider ${access} operation is unavailable`);
    let validate: import('ajv').ValidateFunction;
    try {
      const Validator = tool.inputSchema.$schema === 'https://json-schema.org/draft/2020-12/schema' ? Ajv2020 : Ajv;
      validate = new Validator({ strict: false, validateFormats: false }).compile(tool.inputSchema);
    } catch {
      throw new Error('Memory provider argument schema is unavailable');
    }
    if (!validate(this.scopedArgs(input.backend, input.args))) {
      // Never include submitted values or provider-supplied diagnostic text.
      throw new MemoryProviderArgumentsError('Invalid memory provider arguments; consult the operation inputSchema before retrying');
    }
  }

  async callTool(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
    access: readonly MemoryToolAccess[];
    name: string;
    args?: Record<string, unknown>;
    abortSignal?: AbortSignal;
    beforeCall?: () => Promise<void>;
  }): Promise<unknown> {
    const operationAccess = this.policy.require(input.backend, input.name, input.access);
    return this.withStoreExclusive(input, async () => {
      input.abortSignal?.throwIfAborted();
      await input.beforeCall?.();
      const active = await this.connect(input);
      input.abortSignal?.throwIfAborted();
      await input.beforeCall?.();
      const args = this.scopedArgs(input.backend, input.args);
      const lifecycleBinding =
        this.lifecycle && input.backend === MemoryBackendKind.INVESTIGATIVE
          ? { backend: input.backend, scope: input.scope, dataDir: active.binding.dataDir }
          : null;
      if (lifecycleBinding && operationAccess !== 'read') await this.lifecycle!.startWrite(lifecycleBinding);
      const result = await active.client.callTool({ name: input.name, arguments: args }, undefined, {
        ...(input.abortSignal ? { signal: input.abortSignal } : {}),
        timeout: 60_000,
      });
      const content = result.content;
      const texts = Array.isArray(content)
        ? content.flatMap((part) => (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? [part.text] : []))
        : [];
      if (result.isError) throw new Error((texts.join('\n') || 'Scoped memory MCP tool failed').slice(0, 1000));
      let verifiedStatus = false;
      for (const text of texts) {
        let response: unknown;
        try {
          response = JSON.parse(text);
        } catch {
          continue;
        }
        if (response && typeof response === 'object' && 'success' in response && response.success === false) {
          const reason = 'error' in response && typeof response.error === 'string' ? response.error : 'Scoped memory operation was unsuccessful';
          throw new Error(reason.slice(0, 1000));
        }
        if (response && typeof response === 'object' && 'error' in response && response.error) {
          const expectedAbsence =
            input.backend === MemoryBackendKind.INVESTIGATIVE &&
            input.name === 'mempalace_get_drawer' &&
            memoryRecordAbsent(input.backend, input.scope.id, args, response);
          if (!expectedAbsence) throw new Error('Scoped memory provider returned an error response');
        }
        if (
          input.name === 'mempalace_status' &&
          response &&
          typeof response === 'object' &&
          'total_drawers' in response &&
          Number.isSafeInteger(response.total_drawers) &&
          (response.total_drawers as number) >= 0 &&
          !('partial' in response && response.partial) &&
          !('sqlite_integrity_failed' in response && response.sqlite_integrity_failed)
        )
          verifiedStatus = true;
      }
      if (lifecycleBinding && verifiedStatus) await this.lifecycle!.confirmReady(lifecycleBinding);
      return content;
    });
  }

  private scopedArgs(backend: MemoryBackendKind, args?: Record<string, unknown>): Record<string, unknown> {
    const next = { ...(args ?? {}) };
    const scopeKeys = ['project', 'workspace', 'scopes', 'scope', 'global', 'any_owner', 'palace', 'palace_path', 'data_dir'];
    if (backend === MemoryBackendKind.OPERATIONAL || backend === MemoryBackendKind.INVESTIGATIVE) {
      for (const key of scopeKeys) delete next[key];
    }
    return next;
  }

  async status(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
  }): Promise<MemoryStoreBinding> {
    const dataDir = this.paths.resolveDataDir(input);
    const wikiRoot = this.paths.resolvePortableWikiRoot(input);
    const processKey = this.paths.processKey(input);
    const installed = this.runtimes.resolveInstalled(input.backend);
    if (!installed) {
      return {
        backend: input.backend,
        scope: input.scope,
        dataDir,
        wikiRoot,
        portableWikiMode: input.scope.type === MemoryStoreScopeType.PROJECT ? 'stopped-store-bridge' : null,
        runtimeVersion: '',
        status: MemoryRuntimeStatus.MISSING,
        processKey,
      };
    }
    return {
      backend: input.backend,
      scope: input.scope,
      dataDir,
      wikiRoot,
      portableWikiMode: input.scope.type === MemoryStoreScopeType.PROJECT ? 'stopped-store-bridge' : null,
      runtimeVersion: installed.version,
      status: this.bindingMatches(this.clients.get(processKey)?.binding, dataDir, wikiRoot) ? MemoryRuntimeStatus.READY : MemoryRuntimeStatus.STOPPED,
      processKey,
    };
  }

  async disconnect(processKey: string): Promise<void> {
    this.connectionControllers.get(processKey)?.abort(new Error('Memory runtime disconnected'));
    await this.connecting.get(processKey)?.catch(() => {});
    const active = this.clients.get(processKey);
    if (active) {
      // Keep the identity outside the client map: onclose may clear that map
      // before the operating system has actually reaped the child.
      if (!this.unverifiedExits.has(processKey)) this.unverifiedExits.set(processKey, active.processId ?? active.transport.pid ?? 0);
      await active.client.close().catch(() => {});
    }
    const pid = this.unverifiedExits.get(processKey);
    if (pid !== undefined) {
      await verifyMemoryProcessExit(pid);
      this.unverifiedExits.delete(processKey);
    }
    this.clients.delete(processKey);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    await Promise.all([...new Set([...this.clients.keys(), ...this.connecting.keys(), ...this.unverifiedExits.keys()])].map((key) => this.disconnect(key)));
  }

  private async connect(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
  }): Promise<ActiveMemoryClient> {
    if (this.shuttingDown) throw new Error('Memory runtime gateway is shutting down');
    const processKey = this.paths.processKey(input);
    if (this.stoppedStores.has(processKey)) throw new Error('Memory store is stopped for maintenance');
    const previousPid = this.unverifiedExits.get(processKey);
    if (previousPid !== undefined) {
      await verifyMemoryProcessExit(previousPid, 0);
      this.unverifiedExits.delete(processKey);
      this.clients.delete(processKey);
    }
    const dataDir = this.paths.resolveDataDir(input);
    if (await this.initialRestorePending(dataDir)) throw new Error('Project memory restoration is incomplete; import the shared memory again before use');
    const wikiRoot = this.paths.resolvePortableWikiRoot(input);
    await this.observeInvestigativeStore({ ...input, dataDir });
    const existing = this.clients.get(processKey);
    if (existing && this.bindingMatches(existing.binding, dataDir, wikiRoot)) return existing;
    if (existing) await this.disconnect(processKey);
    const inFlight = this.connecting.get(processKey);
    if (inFlight) {
      const active = await inFlight;
      if (this.shuttingDown) throw new Error('Memory runtime gateway is shutting down');
      return this.bindingMatches(active.binding, dataDir, wikiRoot) ? active : this.connect(input);
    }
    if (this.shuttingDown) throw new Error('Memory runtime gateway is shutting down');
    const controller = new AbortController();
    this.connectionControllers.set(processKey, controller);
    const connection = this.open(input, processKey, dataDir, controller.signal).finally(() => {
      if (this.connecting.get(processKey) === connection) this.connecting.delete(processKey);
      if (this.connectionControllers.get(processKey) === controller) this.connectionControllers.delete(processKey);
    });
    this.connecting.set(processKey, connection);
    return connection;
  }

  private async open(
    input: {
      backend: MemoryBackendKind;
      scope: MemoryStoreScope;
      project?: { id: UUID | string; localFolderPath?: string | null } | null;
    },
    processKey: string,
    dataDir = this.paths.resolveDataDir(input),
    signal = new AbortController().signal,
  ): Promise<ActiveMemoryClient> {
    signal.throwIfAborted();
    const installed = this.runtimes.resolveInstalled(input.backend);
    if (!installed) throw new Error(`${input.backend} memory runtime is not installed`);
    await harnessFilesystemIo(dataDir, 'root', 'ensurePrivateRoot');
    signal.throwIfAborted();
    // Project memory is shared through the project's Git as a text bridge under
    // `<portable-root>/memories`; live runtime stores remain local because the
    // pinned provider still owns `<data-dir>/wiki` and its nested Git metadata.
    // Restoring a
    // shared export into an absent store (fresh clone) is handled explicitly via
    // importProjectMemory — NOT automatically here — because provider rebuild
    // semantics (ai-memory init over restored wiki, mempalace WAL replay) are
    // provider-specific and must be driven by a verified restore flow.
    if (input.scope.type === MemoryStoreScopeType.PROJECT) await this.ignoreRuntimeProjectMemoryArtifacts(dataDir);
    signal.throwIfAborted();
    if (input.backend === MemoryBackendKind.OPERATIONAL) await this.ensureAiMemoryInitialized(installed, dataDir, signal);
    signal.throwIfAborted();

    const args =
      input.backend === MemoryBackendKind.OPERATIONAL
        ? ['--data-dir', dataDir, 'serve', '--transport', 'stdio', '--workspace', 'lilka', '--project', input.scope.id]
        : ['--palace', dataDir];
    const transport = new StdioClientTransport({ ...isolateMemoryProcess(installed, dataDir, args), stderr: 'pipe' });
    const closeTransport = transport.close.bind(transport);
    let transportClosing: Promise<void> | undefined;
    transport.close = () =>
      (transportClosing ??= (async () => {
        // Capture before the SDK clears its process handle, including failures
        // before an ActiveMemoryClient has been published in the client map.
        const pid = transport.pid;
        if (pid) this.unverifiedExits.set(processKey, pid);
        await closeTransport();
        if (pid) {
          await verifyMemoryProcessExit(pid);
          if (this.unverifiedExits.get(processKey) === pid) this.unverifiedExits.delete(processKey);
        }
      })());
    // Drain diagnostics without logging private memory contents or blocking the child.
    transport.stderr?.on('data', () => {});
    const client = new Client({ name: 'lilka-memory', version: '1.0.0' });
    let closing: Promise<void> | undefined;
    const close = () => (closing ??= client.close().catch(() => {}));
    const onAbort = () => {
      void close();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    let closed = false;
    client.onclose = () => {
      closed = true;
      const active = this.clients.get(processKey);
      if (active?.client === client) {
        this.unverifiedExits.set(processKey, active.processId);
        this.clients.delete(processKey);
      }
    };
    try {
      signal.throwIfAborted();
      await client.connect(transport, { timeout: 30_000, signal });
      signal.throwIfAborted();
      if (closed) throw new Error('Memory runtime closed during connection');
      const active: ActiveMemoryClient = {
        client,
        transport,
        processId: transport.pid ?? 0,
        binding: {
          backend: input.backend,
          scope: input.scope,
          dataDir,
          wikiRoot: this.paths.resolvePortableWikiRoot(input),
          portableWikiMode: input.scope.type === MemoryStoreScopeType.PROJECT ? 'stopped-store-bridge' : null,
          runtimeVersion: installed.version,
          status: MemoryRuntimeStatus.READY,
          processKey,
        },
      };
      this.clients.set(processKey, active);
      return active;
    } catch (error) {
      await close();
      throw error;
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  private bindingMatches(binding: MemoryStoreBinding | undefined, dataDir: string, wikiRoot: string | null): boolean {
    return binding?.dataDir === dataDir && (binding.wikiRoot ?? null) === wikiRoot;
  }

  private async initialRestorePending(dataDir: string): Promise<boolean> {
    return this.safeStat(dataDir, ScopedMemoryMcpGateway.INITIAL_RESTORE_MARKER).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    );
  }

  private async ensureAiMemoryInitialized(runtime: InstalledMemoryRuntime, dataDir: string, signal: AbortSignal): Promise<void> {
    try {
      const marker = await this.safeStat(dataDir, 'config.toml');
      if (marker.symbolic || !marker.file) throw new Error('Memory configuration must be a regular file');
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      // Initialisation below owns the directory and is safe to repeat before a
      // server for this store is registered in the client map.
    }
    await this.run(isolateMemoryProcess(runtime, dataDir, ['--data-dir', dataDir, 'init']), signal);
    this.logger.info(`Initialized operational memory store at ${dataDir}`);
  }

  private run(execution: ReturnType<typeof isolateMemoryProcess>, signal: AbortSignal): Promise<void> {
    return new Promise((resolveRun, rejectRun) => {
      if (signal.aborted) {
        rejectRun(signal.reason);
        return;
      }
      const child = spawn(execution.command, execution.args, { cwd: execution.cwd, env: execution.env, shell: false, stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      let failure: Error | undefined;
      let escalation: ReturnType<typeof setTimeout> | undefined;
      const stop = (error: Error) => {
        failure ??= error;
        child.kill('SIGTERM');
        escalation ??= setTimeout(() => child.kill('SIGKILL'), 1000);
      };
      const onAbort = () => stop(signal.reason instanceof Error ? signal.reason : new Error('Memory initialization cancelled'));
      const timeout = setTimeout(() => stop(new Error('Memory initialization timed out after 30000 ms')), 30_000);
      const cleanup = () => {
        clearTimeout(timeout);
        clearTimeout(escalation);
        signal.removeEventListener('abort', onAbort);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-65_536);
      });
      child.once('error', (error) => {
        cleanup();
        rejectRun(error);
      });
      child.once('close', (code) => {
        cleanup();
        if (failure) rejectRun(failure);
        else if (code === 0) resolveRun();
        else rejectRun(new Error(stderr.trim() || `${execution.command} exited with code ${code ?? 'unknown'}`));
      });
    });
  }
}
