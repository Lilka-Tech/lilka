import { Injectable } from '@nestjs/common';
import Ajv from 'ajv';
import { MemoryBackendKind, MemoryRuntimeStatus, type MemoryStoreBinding, type ResolveMemoryStoreInput } from '../memory-runtime.types';
import type { CheckpointInspection } from './git-checkpoint-inspection';
import { MemoryMcpToolPolicyService, type MemoryToolAccess } from './memory-mcp-tool-policy.service';
import { MemoryStoreOperationQueue } from './memory-store-operation-queue';
import { NativeMemoryMigrationService } from './native-memory-migration.service';
import { NativeMemoryProjectionService } from './native-memory-projection.service';
import { NativeMemoryStoreService, nativeMemoryPath } from './native-memory-store.service';

export type MemoryMcpToolDescriptor = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  access: MemoryToolAccess;
};
export class MemoryProviderArgumentsError extends Error {}
export type ProjectMemoryBridgeResult = {
  files: number;
  mode: 'stopped-store-bridge';
  portableRoot: string;
};
type ToolInput = ResolveMemoryStoreInput & {
  /** Internal immutable audit identity; never part of any model tool schema. */
  recordId?: string;
  name: string;
  args?: Record<string, unknown>;
  access: readonly MemoryToolAccess[];
  abortSignal?: AbortSignal;
  beforeCall?: () => Promise<void>;
  provenance?: { sourceIds?: string[]; taskId?: string };
};

/** Compatibility boundary for audited curation/history consumers. No external provider or process. */
@Injectable()
export class ScopedMemoryMcpGateway {
  private readonly operations = new MemoryStoreOperationQueue();
  constructor(
    private readonly store: NativeMemoryStoreService,
    private readonly projection: NativeMemoryProjectionService,
    private readonly policy: MemoryMcpToolPolicyService,
    private readonly migration: NativeMemoryMigrationService,
  ) {}

  private assertBackend(input: ResolveMemoryStoreInput) {
    if (input.backend !== MemoryBackendKind.OPERATIONAL) throw new Error('Only native operational memory is supported');
  }
  private async prepare(input: ResolveMemoryStoreInput) {
    this.assertBackend(input);
    const result = await this.migration.migrate(input);
    if (result.conflicts) throw new Error('Legacy memory migration requires conflict resolution before native activation');
  }
  async hasStore(input: ResolveMemoryStoreInput): Promise<boolean> {
    await this.prepare(input);
    return (await this.store.list(input, { limit: 1 })).total > 0;
  }
  withStoreExclusive<T>(input: Pick<ResolveMemoryStoreInput, 'backend' | 'scope'>, work: () => Promise<T>): Promise<T> {
    return this.operations.run(JSON.stringify([input.backend, input.scope.type, input.scope.id]), work);
  }
  async listTools(input: ResolveMemoryStoreInput & { access: readonly MemoryToolAccess[] }): Promise<MemoryMcpToolDescriptor[]> {
    this.assertBackend(input);
    const schema = (properties: Record<string, unknown>, required: string[] = []) => ({
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    });
    const path = { type: 'string', minLength: 1, maxLength: 1024 };
    const paging = {
      offset: { type: 'integer', minimum: 0 },
      limit: { type: 'integer', minimum: 1, maximum: 100 },
    };
    const descriptors = [
      {
        name: 'memory_read_page',
        inputSchema: schema({ path }, ['path']),
        access: 'read',
      },
      {
        name: 'memory_query',
        inputSchema: schema({ query: { type: 'string' }, ...paging }, ['query']),
        access: 'read',
      },
      { name: 'memory_recent', inputSchema: schema(paging), access: 'read' },
      { name: 'memory_status', inputSchema: schema({}), access: 'read' },
      {
        name: 'memory_briefing',
        inputSchema: schema({ recent_pages_limit: paging.limit }),
        access: 'read',
      },
      {
        name: 'memory_write_page',
        inputSchema: schema(
          {
            path,
            body: { type: 'string', maxLength: 100000 },
            title: { type: 'string', maxLength: 300 },
            expectedRevision: { type: 'integer', minimum: 0 },
            requestKey: { type: 'string' },
          },
          ['path', 'body', 'expectedRevision'],
        ),
        access: 'write',
      },
      {
        name: 'memory_move',
        inputSchema: schema(
          {
            path,
            toPath: path,
            expectedRevision: { type: 'integer', minimum: 1 },
          },
          ['path', 'toPath', 'expectedRevision'],
        ),
        access: 'write',
      },
      {
        name: 'memory_delete_page',
        inputSchema: schema(
          {
            path,
            expectedRevision: { type: 'integer', minimum: 1 },
            requestKey: { type: 'string' },
          },
          ['path', 'expectedRevision'],
        ),
        access: 'forget',
      },
    ] as MemoryMcpToolDescriptor[];
    return descriptors.filter((tool) => input.access.includes(tool.access));
  }
  async validateWrite(
    input: ResolveMemoryStoreInput & {
      name: string;
      args?: Record<string, unknown>;
    },
  ) {
    return this.validateOperation(input, 'write');
  }
  async validateRead(
    input: ResolveMemoryStoreInput & {
      name: string;
      args?: Record<string, unknown>;
    },
  ) {
    return this.validateOperation(input, 'read');
  }
  private async validateOperation(
    input: ResolveMemoryStoreInput & {
      name: string;
      args?: Record<string, unknown>;
    },
    access: MemoryToolAccess,
  ) {
    this.policy.require(input.backend, input.name, [access]);
    const tool = (await this.listTools({ ...input, access: [access] })).find((tool) => tool.name === input.name);
    if (!tool || !new Ajv({ strict: false, validateFormats: false }).compile(tool.inputSchema)(input.args ?? {}))
      throw new MemoryProviderArgumentsError('Invalid native memory arguments; consult the operation schema');
    for (const field of ['path', 'toPath']) {
      if (typeof input.args?.[field] === 'string') {
        try {
          nativeMemoryPath(input.args[field] as string);
        } catch {
          throw new MemoryProviderArgumentsError('Invalid native memory arguments: unsafe document path');
        }
      }
    }
  }
  async nativeRecords(input: ResolveMemoryStoreInput, recordId: string) {
    await this.prepare(input);
    const matches = (await this.store.all(input)).filter((record) => record.id === recordId);
    if (matches.filter((record) => !record.deleted).length > 1) throw new Error('Native record identity is ambiguous');
    return matches;
  }
  async resolveNativeRecord(input: ResolveMemoryStoreInput, recordId: string, includeDeleted = false) {
    const matches = await this.nativeRecords(input, recordId);
    const active = matches.find((record) => !record.deleted);
    return active ?? (includeDeleted ? (matches.sort((a, b) => b.revision - a.revision || b.updatedAt.localeCompare(a.updatedAt))[0] ?? null) : null);
  }

  async callTool(input: ToolInput): Promise<unknown> {
    this.assertBackend(input);
    const access = this.policy.require(input.backend, input.name, input.access);
    await this.validateOperation(input, access);
    return this.withStoreExclusive(input, async () => {
      input.abortSignal?.throwIfAborted();
      await input.beforeCall?.();
      await this.prepare(input);
      const args = { ...input.args };
      if (input.recordId) {
        const record = await this.resolveNativeRecord(input, input.recordId);
        if (record) args.path = record.path;
        else if (input.name !== 'memory_read_page') throw new Error('Audited native record no longer exists');
        else
          return [
            {
              type: 'text',
              text: JSON.stringify({
                native: true,
                found: false,
                path: input.args?.path,
                scopeId: input.scope.id,
                recordId: input.recordId,
              }),
            },
          ];
      }
      let result: unknown;
      switch (input.name) {
        case 'memory_read_page': {
          const record = await this.store.read(input, args.path as string);
          result =
            record && !record.deleted
              ? { ...record, native: true }
              : {
                  found: false,
                  path: args.path,
                  scopeId: input.scope.id,
                  native: true,
                };
          break;
        }
        case 'memory_query': {
          const found = await this.store.search(input, args as { query: string; limit?: number; offset?: number });
          result = { hits: found.records, total: found.total };
          break;
        }
        case 'memory_recent': {
          const found = await this.store.list(input, args);
          result = { pages: found.records, total: found.total };
          break;
        }
        case 'memory_briefing':
          result = {
            pages: [await this.store.read(input, 'memory.md')].filter(Boolean),
          };
          break;
        case 'memory_status':
          result = {
            native: true,
            total_pages: (await this.store.list(input, { limit: 1 })).total,
          };
          break;
        case 'memory_write_page':
          result = await this.store.write(input, {
            ...args,
            ...input.provenance,
          } as {
            path: string;
            body: string;
            title?: string;
            expectedRevision?: number;
            requestKey?: string;
          });
          break;
        case 'memory_move':
          result = await this.store.move(input, args as { path: string; toPath: string; expectedRevision?: number });
          break;
        case 'memory_delete_page':
          result = await this.store.remove(
            input,
            args as {
              path: string;
              expectedRevision?: number;
              requestKey?: string;
            },
          );
          break;
        default:
          throw new Error('Unsupported native memory operation');
      }
      input.abortSignal?.throwIfAborted();
      return [
        {
          type: 'text',
          text: JSON.stringify(result && typeof result === 'object' && !Array.isArray(result) ? { ...result, native: true } : result),
        },
      ];
    });
  }
  async initializationState(_input: ResolveMemoryStoreInput) {
    return null;
  }
  async status(input: ResolveMemoryStoreInput): Promise<MemoryStoreBinding> {
    this.assertBackend(input);
    const status = await this.projection.status(input);
    return {
      backend: input.backend,
      scope: input.scope,
      dataDir: status.root ?? '',
      wikiRoot: status.root,
      portableWikiMode: null,
      runtimeVersion: 'native-1',
      status: MemoryRuntimeStatus.READY,
      processKey: `native:${input.scope.type}:${input.scope.id}`,
    };
  }
  async exportProjectMemory(input: ResolveMemoryStoreInput, authorize: () => Promise<void> = async () => {}): Promise<ProjectMemoryBridgeResult> {
    await authorize();
    const status = await this.projection.reconcile(input);
    await authorize();
    if (status.conflicts.length || status.errors.length || status.pending) throw new Error('Native memory projection requires reconciliation');
    return {
      files: (await this.store.list(input, { limit: 1 })).total,
      mode: 'stopped-store-bridge',
      portableRoot: status.root ?? '',
    };
  }
  async importProjectMemory(input: ResolveMemoryStoreInput) {
    return this.exportProjectMemory(input);
  }
  async inspectOperationalCheckpoint(
    input: ResolveMemoryStoreInput,
    record: { path: string; body: string },
    authorize: () => Promise<void>,
  ): Promise<CheckpointInspection> {
    nativeMemoryPath(record.path);
    if (!record.body || record.body.length > 100000 || record.path.split('/').length > 30) throw new Error('Invalid checkpoint record locator');
    await authorize();
    const current = await this.store.read(input, record.path);
    await authorize();
    return {
      state: current?.body === record.body ? 'present' : 'unknown',
      commits: 0,
      objects: 0,
    };
  }
  async forgetOperationalHistoricalSql(
    _input: ResolveMemoryStoreInput,
    _record: { path: string; expectedBody: string },
    _authorize: () => Promise<void>,
    _persistIntent: (intent: { beforeHash: string; afterHash: string; removedPageIds: string[] }) => Promise<void>,
  ): Promise<{ removedPageIds: string[]; published: boolean }> {
    throw new Error('Legacy SQL maintenance cannot be applied to native memory; use native record purge');
  }
  async reconcileOperationalHistoricalSql<T>(
    _input: ResolveMemoryStoreInput,
    _authorize: () => Promise<void>,
    _reconcile: (observedHash: string) => Promise<T>,
  ): Promise<T> {
    throw new Error('Legacy SQL publication cannot be reconciled against native SQLite');
  }
  async forgetInvestigativeWal(_input: ResolveMemoryStoreInput, _drawerId: string, _authorize: () => Promise<void>): Promise<void> {
    throw new Error('Investigative memory is unsupported');
  }
  async disconnect(_processKey: string): Promise<void> {}
}
