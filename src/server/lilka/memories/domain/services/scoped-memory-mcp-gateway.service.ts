import { spawn } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { harnessFilesystemIo, harnessGit } from '@/server/lilka/harness/domain/services/harness-native-filesystem';
import { Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { UUID } from '@/server/shared/types/uuid';
import { MemoryBackendKind, MemoryRuntimeStatus, MemoryStoreScopeType, type MemoryStoreBinding, type MemoryStoreScope } from '../memory-runtime.types';
import { MemoryMcpToolPolicyService, type MemoryToolAccess } from './memory-mcp-tool-policy.service';
import { isolateMemoryProcess } from './memory-process-isolation';
import { MemoryRuntimeInstallService, type InstalledMemoryRuntime } from './memory-runtime-install.service';
import { MemoryStorePathService } from './memory-store-path.service';

export type MemoryMcpToolDescriptor = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  access: MemoryToolAccess;
};

type ActiveMemoryClient = {
  client: Client;
  transport: StdioClientTransport;
  binding: MemoryStoreBinding;
};

@Injectable()
export class ScopedMemoryMcpGateway implements OnModuleDestroy, OnModuleInit {
  private readonly clients = new Map<string, ActiveMemoryClient>();
  private readonly connecting = new Map<string, Promise<ActiveMemoryClient>>();
  private readonly connectionControllers = new Map<string, AbortController>();
  private shuttingDown = false;

  constructor(
    @InjectPinoLogger(ScopedMemoryMcpGateway.name) private readonly logger: PinoLogger,
    private readonly paths: MemoryStorePathService,
    private readonly runtimes: MemoryRuntimeInstallService,
    private readonly policy: MemoryMcpToolPolicyService,
    @Optional() @InjectRepository(ProjectEntity) private readonly projects?: Repository<ProjectEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const project of await this.projects?.find({ select: { id: true, localFolderPath: true } }) ?? []) {
      if (!project.localFolderPath) continue;
      try {
        const dataDir = this.paths.resolveDataDir({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT, id: project.id }, project });
        const directory = await this.safeStat(dirname(dirname(dataDir)), basename(dirname(dataDir))).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        if (directory?.directory && !directory.symbolic) await this.excludeProjectMemoryFromParentGit(dataDir);
      } catch (error) {
        this.logger.warn?.({ projectId: project.id, error: error instanceof Error ? error.message : String(error) }, 'Could not protect existing private memory store');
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

  private async excludeProjectMemoryFromParentGit(dataDir: string): Promise<void> {
    await harnessFilesystemIo(dirname(dataDir), '.gitignore', 'appendIgnore');
  }

  private safeStat(root: string, relative: string): Promise<{ file: boolean; directory: boolean; symbolic: boolean }> {
    return harnessFilesystemIo(root, relative, 'stat');
  }

  async listTools(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
    access: readonly MemoryToolAccess[];
  }): Promise<MemoryMcpToolDescriptor[]> {
    const active = await this.connect(input);
    const response = await active.client.listTools(undefined, { timeout: 30_000 });
    return this.policy.filter(input.backend, response.tools ?? [], input.access).map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: (tool.inputSchema ?? { type: 'object', properties: {} }) as Record<string, unknown>,
      access: this.policy.require(input.backend, tool.name, input.access),
    }));
  }

  async callTool(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
    access: readonly MemoryToolAccess[];
    name: string;
    args?: Record<string, unknown>;
    abortSignal?: AbortSignal;
  }): Promise<unknown> {
    this.policy.require(input.backend, input.name, input.access);
    const active = await this.connect(input);
    const args = this.scopedArgs(input.backend, input.args);
    const result = await active.client.callTool({ name: input.name, arguments: args }, undefined, {
      ...(input.abortSignal ? { signal: input.abortSignal } : {}),
      timeout: 60_000,
    });
    const content = result.content;
    const texts = Array.isArray(content)
      ? content.flatMap((part) => (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? [part.text] : []))
      : [];
    if (result.isError) throw new Error((texts.join('\n') || 'Scoped memory MCP tool failed').slice(0, 1000));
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
    }
    return content;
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
    const processKey = this.paths.processKey(input);
    const installed = this.runtimes.resolveInstalled(input.backend);
    if (!installed) {
      return { backend: input.backend, scope: input.scope, dataDir, runtimeVersion: '', status: MemoryRuntimeStatus.MISSING, processKey };
    }
    return {
      backend: input.backend,
      scope: input.scope,
      dataDir,
      runtimeVersion: installed.version,
      status: this.clients.get(processKey)?.binding.dataDir === dataDir ? MemoryRuntimeStatus.READY : MemoryRuntimeStatus.STOPPED,
      processKey,
    };
  }

  async disconnect(processKey: string): Promise<void> {
    this.connectionControllers.get(processKey)?.abort(new Error('Memory runtime disconnected'));
    await this.connecting.get(processKey)?.catch(() => {});
    const active = this.clients.get(processKey);
    if (!active) return;
    this.clients.delete(processKey);
    await active.client.close().catch(() => {});
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    await Promise.all([...new Set([...this.clients.keys(), ...this.connecting.keys()])].map((key) => this.disconnect(key)));
  }

  private async connect(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
  }): Promise<ActiveMemoryClient> {
    if (this.shuttingDown) throw new Error('Memory runtime gateway is shutting down');
    const processKey = this.paths.processKey(input);
    const dataDir = this.paths.resolveDataDir(input);
    const existing = this.clients.get(processKey);
    if (existing?.binding.dataDir === dataDir) return existing;
    if (existing) await this.disconnect(processKey);
    const inFlight = this.connecting.get(processKey);
    if (inFlight) {
      const active = await inFlight;
      if (this.shuttingDown) throw new Error('Memory runtime gateway is shutting down');
      return active.binding.dataDir === dataDir ? active : this.connect(input);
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
    if (input.scope.type === MemoryStoreScopeType.PROJECT) await this.excludeProjectMemoryFromParentGit(dataDir);
    signal.throwIfAborted();
    if (input.backend === MemoryBackendKind.OPERATIONAL) await this.ensureAiMemoryInitialized(installed, dataDir, signal);
    signal.throwIfAborted();
    if (input.backend === MemoryBackendKind.OPERATIONAL && input.scope.type === MemoryStoreScopeType.PROJECT)
      await this.ensureIndependentProjectRepository(dataDir);
    signal.throwIfAborted();

    const args =
      input.backend === MemoryBackendKind.OPERATIONAL
        ? ['--data-dir', dataDir, 'serve', '--transport', 'stdio', '--workspace', 'lilka', '--project', input.scope.id]
        : ['--palace', dataDir];
    const transport = new StdioClientTransport({ ...isolateMemoryProcess(installed, dataDir, args), stderr: 'pipe' });
    const closeTransport = transport.close.bind(transport);
    let transportClosing: Promise<void> | undefined;
    transport.close = () => transportClosing ??= closeTransport();
    // Drain diagnostics without logging private memory contents or blocking the child.
    transport.stderr?.on('data', () => {});
    const client = new Client({ name: 'lilka-memory', version: '1.0.0' });
    let closing: Promise<void> | undefined;
    const close = () => closing ??= client.close().catch(() => {});
    const onAbort = () => { void close(); };
    signal.addEventListener('abort', onAbort, { once: true });
    let closed = false;
    client.onclose = () => {
      closed = true;
      if (this.clients.get(processKey)?.client === client) this.clients.delete(processKey);
    };
    try {
      signal.throwIfAborted();
      await client.connect(transport, { timeout: 30_000, signal });
      signal.throwIfAborted();
      if (closed) throw new Error('Memory runtime closed during connection');
      const active: ActiveMemoryClient = {
        client,
        transport,
        binding: {
          backend: input.backend,
          scope: input.scope,
          dataDir,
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

  private async ensureIndependentProjectRepository(dataDir: string): Promise<void> {
    try {
      const existing = await this.safeStat(dataDir, '.git');
      if (!existing.directory || existing.symbolic) throw new Error('Memory Git root must be a real directory');
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await harnessGit(dataDir, ['init', '-b', 'main']);
    try {
      const ignore = await this.safeStat(dataDir, '.gitignore');
      if (ignore.symbolic || !ignore.file) throw new Error('Memory Git ignore must be a regular file');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await harnessFilesystemIo(dataDir, '.gitignore', 'write', ['*.db', '*.db-*', '*.sqlite', '*.sqlite-*', 'logs/', 'tmp/', ''].join('\n'), true);
    }
  }

  private run(execution: ReturnType<typeof isolateMemoryProcess>, signal: AbortSignal): Promise<void> {
    return new Promise((resolveRun, rejectRun) => {
      if (signal.aborted) { rejectRun(signal.reason); return; }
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
      const cleanup = () => { clearTimeout(timeout); clearTimeout(escalation); signal.removeEventListener('abort', onAbort); };
      signal.addEventListener('abort', onAbort, { once: true });
      child.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-65_536); });
      child.once('error', error => { cleanup(); rejectRun(error); });
      child.once('close', (code) => {
        cleanup();
        if (failure) rejectRun(failure);
        else if (code === 0) resolveRun();
        else rejectRun(new Error(stderr.trim() || `${execution.command} exited with code ${code ?? 'unknown'}`));
      });
    });
  }
}
