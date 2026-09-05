import { spawn } from 'node:child_process';
import { access, mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { UUID } from '@/server/shared/types/uuid';
import {
  MemoryBackendKind,
  MemoryRuntimeStatus,
  MemoryStoreScopeType,
  type MemoryStoreBinding,
  type MemoryStoreScope,
} from '../memory-runtime.types';
import { MemoryMcpToolPolicyService, type MemoryToolAccess } from './memory-mcp-tool-policy.service';
import { MemoryRuntimeInstallService } from './memory-runtime-install.service';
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
export class ScopedMemoryMcpGateway implements OnModuleDestroy {
  private readonly clients = new Map<string, ActiveMemoryClient>();
  private readonly connecting = new Map<string, Promise<ActiveMemoryClient>>();

  constructor(
    @InjectPinoLogger(ScopedMemoryMcpGateway.name) private readonly logger: PinoLogger,
    private readonly paths: MemoryStorePathService,
    private readonly runtimes: MemoryRuntimeInstallService,
    private readonly policy: MemoryMcpToolPolicyService,
  ) {}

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
    const result = await active.client.callTool(
      { name: input.name, arguments: args },
      undefined,
      { ...(input.abortSignal ? { signal: input.abortSignal } : {}), timeout: 60_000 },
    );
    return result.content;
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
      status: this.clients.has(processKey) ? MemoryRuntimeStatus.READY : MemoryRuntimeStatus.STOPPED,
      processKey,
    };
  }

  async disconnect(processKey: string): Promise<void> {
    const active = this.clients.get(processKey);
    if (!active) return;
    this.clients.delete(processKey);
    await active.client.close().catch(() => {});
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.clients.keys()].map((key) => this.disconnect(key)));
  }

  private async connect(input: {
    backend: MemoryBackendKind;
    scope: MemoryStoreScope;
    project?: { id: UUID | string; localFolderPath?: string | null } | null;
  }): Promise<ActiveMemoryClient> {
    const processKey = this.paths.processKey(input);
    const existing = this.clients.get(processKey);
    if (existing) return existing;
    const inFlight = this.connecting.get(processKey);
    if (inFlight) return inFlight;
    const connection = this.open(input, processKey).finally(() => this.connecting.delete(processKey));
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
  ): Promise<ActiveMemoryClient> {
    const installed = this.runtimes.resolveInstalled(input.backend);
    if (!installed) throw new Error(`${input.backend} memory runtime is not installed`);
    const dataDir = this.paths.resolveDataDir(input);
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    if (input.backend === MemoryBackendKind.OPERATIONAL) await this.ensureAiMemoryInitialized(installed.command, dataDir);
    if (input.backend === MemoryBackendKind.OPERATIONAL && input.scope.type === MemoryStoreScopeType.PROJECT) await this.ensureIndependentProjectRepository(dataDir);

    const args =
      input.backend === MemoryBackendKind.OPERATIONAL
        ? ['--data-dir', dataDir, 'serve', '--transport', 'stdio', '--workspace', 'lilka', '--project', input.scope.id]
        : ['--palace', dataDir];
    const transport = new StdioClientTransport({ command: installed.command, args, stderr: 'pipe' });
    const client = new Client({ name: 'lilka-memory', version: '1.0.0' });
    try {
      await client.connect(transport, { timeout: 30_000 });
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
      await client.close().catch(() => {});
      throw error;
    }
  }

  private async ensureAiMemoryInitialized(command: string, dataDir: string): Promise<void> {
    try {
      await stat(`${dataDir}/config.toml`);
      return;
    } catch {
      // Initialisation below owns the directory and is safe to repeat before a
      // server for this store is registered in the client map.
    }
    await this.run(command, ['--data-dir', dataDir, 'init']);
    this.logger.info(`Initialized operational memory store at ${dataDir}`);
  }

  private async ensureIndependentProjectRepository(dataDir: string): Promise<void> {
    try {
      await access(join(dataDir, '.git'));
      return;
    } catch {}
    await this.run('git', ['init', '--initial-branch', 'main', dataDir]);
    await writeFile(join(dataDir, '.gitignore'), ['*.db', '*.db-*', '*.sqlite', '*.sqlite-*', 'logs/', 'tmp/', ''].join('\n'), { flag: 'wx' }).catch(() => {});
  }

  private run(command: string, args: string[]): Promise<void> {
    return new Promise((resolveRun, rejectRun) => {
      const child = spawn(command, args, { shell: false, stdio: ['ignore', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
      child.once('error', rejectRun);
      child.once('close', (code) => {
        if (code === 0) resolveRun();
        else rejectRun(new Error(stderr.trim() || `${command} exited with code ${code ?? 'unknown'}`));
      });
    });
  }
}
