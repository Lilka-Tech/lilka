import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { MemoryCandidateInputSchema, MemoryCandidatePathSchema } from '@/server/lilka/memories/domain/memory-candidate.types';
import { MemoryEngineDocumentSchema } from '@/server/lilka/memories/domain/memory-engine.types';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { DotAgentsConsolidationService } from '@/server/lilka/memories/domain/services/dotagents-consolidation.service';
import { DotAgentsFileMutex } from '@/server/lilka/memories/domain/services/dotagents-file-mutex';
import { DotAgentsMemoryFilesService, rotateHistory } from '@/server/lilka/memories/domain/services/dotagents-memory-files.service';
import { frozenMemoryAgency } from '@/server/lilka/memories/domain/services/frozen-memory-agency';
import { MemoryCandidateService } from '@/server/lilka/memories/domain/services/memory-candidate.service';
import { evaluateCandidateDecision } from '@/server/lilka/memories/domain/services/memory-candidate-policy';
import { MemoryContextService } from '@/server/lilka/memories/domain/services/memory-context.service';
import { renderMemoryScopeInstructions } from '@/server/lilka/memories/domain/services/memory-context.types';
import { MemoryEngineExecutionSnapshotService } from '@/server/lilka/memories/domain/services/memory-engine-execution-snapshot.service';
import { selectEngineMemories } from '@/server/lilka/memories/domain/services/memory-engine-retrieval.service';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryStoreOperationQueue } from '@/server/lilka/memories/domain/services/memory-store-operation-queue';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { mempalaceDrawerId, normalizeMemPalaceName } from '@/server/lilka/memories/domain/services/mempalace-drawer-id';
import { nativeMemoryPath } from '@/server/lilka/memories/domain/services/native-memory-identity';
import { verifyOperationalMaintenanceSchema } from '@/server/lilka/memories/domain/services/operational-maintenance-schema';
import { forgetOperationalHistoricalVersion } from '@/server/lilka/memories/domain/services/operational-version-forgetting';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { MemoryRuntimeTargetSchema, NativeMemoryTargetSchema, NativeMemoryWriteSchema } from '@/server/lilka/memories/inbound/dtos/memory.dto';
import { MemoryRouter } from '@/server/lilka/memories/inbound/routers/memory.router';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { matchesDotAgentsGlob } from '@/server/shared/dotagents/dotagents-glob';
import {
  DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES,
  formatFactLine,
  MemoryPolicyConfigSchema,
  mergeMemoryHooksFiles,
  parseConsolidatedUntil,
  parseFactLines,
  parseMemoryHooksFile,
  parseMemoryPolicyConfig,
  serializeMemoryPolicyConfig,
  withConsolidatedUntil,
} from '@/server/shared/dotagents/dotagents-memory.schema';
import { resolveDotAgentsUserRoot } from '@/server/shared/helpers/dotagents-home.helper';

describe('native-memory-router', () => {
  const accountA = '11111111-1111-4111-8111-111111111111';
  const accountB = '22222222-2222-4222-8222-222222222222';
  const projectId = '33333333-3333-4333-8333-333333333333';
  function fixture() {
    const settings = { id: accountB, activeAccountId: accountA };
    const scopedCalls: string[] = [];
    const toggles = new Map<string, boolean>();
    const contextBuilder = { execute: async () => ({}) };
    const migration = { migrate: async () => ({ conflicts: 0 }), principalConfiguration: async () => ({ pending: false, disabledAgents: [] }) };
    const project = { id: projectId, injectMemoryContext: true, harnessSharingEnabled: false };
    const router = new MemoryRouter(
      {
        write: async (input: any) => {
          scopedCalls.push(input.scope.id);
          return {};
        },
        list: async (input: any) => {
          scopedCalls.push(input.scope.id);
          return { records: [], total: 0 };
        },
        readInjection: async (input: any) => toggles.get(input.scope.id) ?? true,
        setInjection: async (input: any, enabled: boolean) => {
          toggles.set(input.scope.id, enabled);
          return enabled;
        },
      } as any,
      {} as any,
      contextBuilder as any,
      { execute: async () => settings } as any,
      {
        findOne: async ({ where }: any) => (where.id === projectId ? project : null),
        update: async (_id: string, data: any) => Object.assign(project, data),
      } as any,
      migration as any,
    );
    return { router, settings, scopedCalls, project, migration, contextBuilder };
  }

  describe('native memory desktop API', () => {
    it('requires optimistic revisions and does not accept a caller account as authority', () => {
      expect(NativeMemoryWriteSchema.safeParse({ scopeType: 'user', path: 'memory.md', body: 'test' }).success).toBe(false);
      expect(NativeMemoryTargetSchema.parse({ scopeType: 'user', accountId: accountB })).toEqual({ scopeType: 'user' });
    });
    it('resolves private memory against the current account and keeps toggles independent across account switches', async () => {
      const { router, settings, scopedCalls } = fixture();
      const target = { scopeType: MemoryStoreScopeType.USER };
      await router.listMemories(target);
      await router.updatePrincipalInjection({ ...target, enabled: false });
      expect(await router.queryPrincipalInjection(target)).toMatchObject({ enabled: false });
      settings.activeAccountId = accountB;
      await router.listMemories(target);
      expect(await router.queryPrincipalInjection(target)).toMatchObject({ enabled: true });
      expect(scopedCalls).toEqual([accountA, accountB]);
      settings.activeAccountId = accountA;
      expect(await router.queryPrincipalInjection(target)).toMatchObject({ enabled: false });
    });
    it('shares project memory independently of account and keeps its toggle on the project', async () => {
      const { router, settings, scopedCalls, project } = fixture();
      const target = { scopeType: MemoryStoreScopeType.PROJECT, projectId };
      await router.listMemories(target);
      settings.activeAccountId = accountB;
      await router.listMemories(target);
      await router.updatePrincipalInjection({ ...target, enabled: false });
      expect(scopedCalls).toEqual([projectId, projectId]);
      expect(project.injectMemoryContext).toBe(false);
      await expect(router.listMemories({ scopeType: MemoryStoreScopeType.PROJECT })).rejects.toThrow('active project');
    });
    it('rejects a delayed draft after switching accounts, including a switch during awaited migration', async () => {
      const { router, settings, scopedCalls, migration } = fixture();
      const draft = {
        scopeType: MemoryStoreScopeType.USER,
        path: 'memory.md',
        body: 'Private account A draft',
        expectedRevision: 0,
        expectedPrincipal: accountA,
      };
      settings.activeAccountId = accountB;
      await expect(router.writeMemory(draft)).rejects.toThrow('Active memory account changed');
      expect(scopedCalls).toEqual([]);
      settings.activeAccountId = accountA;
      migration.migrate = async () => {
        settings.activeAccountId = accountB;
        return { conflicts: 0 };
      };
      await expect(router.writeMemory(draft)).rejects.toThrow('during this request');
      expect(scopedCalls).toEqual([]);
    });
    it('rejects principal context previews from a different account or one switched during assembly', async () => {
      const { router, settings, contextBuilder } = fixture();
      settings.activeAccountId = accountB;
      await expect(router.buildMemoryContext({ expectedPrincipal: accountA })).rejects.toThrow('refresh the context preview');
      settings.activeAccountId = accountA;
      contextBuilder.execute = async () => {
        settings.activeAccountId = accountB;
        return {};
      };
      await expect(router.buildMemoryContext({ expectedPrincipal: accountA })).rejects.toThrow('during the context preview');
    });
    it('returns structured warnings even when there is no rendered context', async () => {
      const { router, contextBuilder } = fixture();
      const warning = { scopeType: 'user', scopeId: accountA, reason: 'Store read unavailable', code: 'unavailable', recovery: 'memory-settings' };
      contextBuilder.execute = async () => ({ warnings: [warning] });
      expect(await router.buildMemoryContext({ expectedPrincipal: accountA })).toEqual({ context: '', warnings: [warning] });
    });
  });
});

describe('dotagents-consolidation', () => {
  const roots: string[] = [];

  async function fixture(lines: string[]): Promise<{ root: string; facts: string }> {
    const root = await mkdtemp(join(tmpdir(), 'lilka-dotagents-consolidation-'));
    roots.push(root);
    const facts = join(root, 'facts', '2026-12-08-caleul.md');
    await mkdir(join(root, 'facts'), { recursive: true });
    await writeFile(facts, lines.join('\n'), 'utf8');
    return { root, facts };
  }

  afterEach(async () => {
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  });

  describe('DotAgentsConsolidationService', () => {
    it('routes facts into brief, domain and discard without mutating agents.md, then checkpoints and prunes', async () => {
      const { root, facts } = await fixture(['[09:00:00] Always run bun instead of npm', '[09:01:00] Auth tokens rotate every 15 minutes', '[09:02:00] Noise']);
      await writeFile(join(root, 'agents.md'), '# User-controlled rules\n', 'utf8');
      const service = new DotAgentsConsolidationService(new DotAgentsFileMutex());
      const result = await service.consolidate(
        root,
        async (fact) => {
          if (fact.text.includes('bun')) return { classification: 'behavior', content: fact.text };
          if (fact.text.includes('tokens')) return { classification: 'domain', target: 'auth', event: 'token-rotation', content: fact.text };
          return { classification: 'discard' };
        },
        MemoryPolicyConfigSchema.parse({ retention: { retention_days: 7 } }),
      );

      expect(result.processed).toBe(3);
      expect(result.behavior).toBe(1);
      expect(result.domain).toBe(1);
      expect(result.discarded).toBe(1);
      expect(await readFile(join(root, 'agents.md'), 'utf8')).toBe('# User-controlled rules\n');
      expect(await readFile(join(root, 'memories', 'brief.md'), 'utf8')).toContain('- Always run bun instead of npm');
      const event = await readFile(join(root, 'memories', 'domains', 'auth', 'token-rotation.md'), 'utf8');
      expect(event).toContain('[AXI-01]');
      expect(await readFile(facts, 'utf8')).toContain('consolidated-until: 09:02:00');
      expect(await readFile(facts, 'utf8')).not.toContain('Always run bun');
    });

    it('keeps the checkpoint before unclassified facts', async () => {
      const { root, facts } = await fixture(['[10:00:00] Known', '[10:05:00] Unknown']);
      const service = new DotAgentsConsolidationService(new DotAgentsFileMutex());
      const result = await service.consolidate(
        root,
        async (fact) => (fact.text === 'Unknown' ? null : { classification: 'behavior', content: fact.text }),
        MemoryPolicyConfigSchema.parse({ retention: { auto_prune_consolidated: false } }),
      );

      expect(result.processed).toBe(1);
      expect(result.pending).toBe(1);
      expect(parseConsolidatedUntil(await readFile(facts, 'utf8'))).toBe('10:00:00');
      // A second pass retries the unclassified fact.
      const second = await service.consolidate(root, async () => ({ classification: 'discard' }), MemoryPolicyConfigSchema.parse({}));
      expect(second.processed).toBe(1);
    });
  });
});

describe('dotagents-memory-schema', () => {
  describe('DotAgents memory policy', () => {
    it('defaults an absent config to the documented policy', () => {
      const config = parseMemoryPolicyConfig(null);
      expect(config.version).toBe(1);
      expect(config.precedence.technical).toEqual(['subproject', 'project', 'user']);
      expect(config.precedence.communication).toEqual(['user', 'project', 'subproject']);
      expect(config.work).toEqual({ enforce_artifacts: false, history_max_bytes: 32768, cleanup_on_complete: 'keep' });
      expect(config.consolidation.trigger).toBe('hybrid');
      expect(config.retention.chronicle_period).toBe('weekly');
    });

    it('parses and round-trips a declarative policy', () => {
      const source = [
        'version: 1',
        'work:',
        '  enforce_artifacts: true',
        '  history_max_bytes: 4096',
        'consolidation:',
        '  trigger: threshold',
        '  pending_facts_threshold: 3',
        'retention:',
        '  auto_prune_consolidated: false',
        '  chronicle_period: daily',
      ].join('\n');
      const config = parseMemoryPolicyConfig(source);
      expect(config.work.enforce_artifacts).toBe(true);
      expect(config.work.history_max_bytes).toBe(4096);
      expect(config.consolidation.trigger).toBe('threshold');
      expect(config.retention.auto_prune_consolidated).toBe(false);
      expect(parseMemoryPolicyConfig(serializeMemoryPolicyConfig(config))).toEqual(config);
    });

    it('rejects out-of-range history ceilings', () => {
      expect(MemoryPolicyConfigSchema.safeParse({ work: { history_max_bytes: 1 } }).success).toBe(false);
    });
  });

  describe('DotAgents memory hooks file', () => {
    it('merges hooks by id with later scopes winning', () => {
      const user = parseMemoryHooksFile('hooks:\n  Stop:\n    - id: extractor\n      action: run_agent_task\n      model_tier: system1\n');
      const project = parseMemoryHooksFile(
        'hooks:\n  Stop:\n    - id: extractor\n      action: run_agent_task\n      model_tier: reasoning\n    - id: history\n      action: update_work_history\n',
      );
      const merged = mergeMemoryHooksFiles([user, project]);
      expect(merged.hooks.Stop).toHaveLength(2);
      expect(merged.hooks.Stop?.find((hook) => hook.id === 'extractor')?.model_tier).toBe('reasoning');
    });

    it('maps portable lifecycle names to Lilka events', () => {
      expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.SessionStart).toBe('session_start');
      expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.PreToolUse).toBe('tool_calling_before');
      expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.PreCompact).toBe('context_compression_before');
      expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.Compact).toBe('context_compression_after');
      expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.SessionReset).toBe('session_reset');
      expect(DOTAGENTS_MEMORY_HOOK_EVENT_ALIASES.Stop).toBe('agent_message_after');
    });
  });

  describe('DotAgents facts and checkpoint', () => {
    it('formats and parses timestamped fact lines', () => {
      const line = formatFactLine('09:41:02', '  The   build uses bun  ');
      expect(line).toBe('[09:41:02] The build uses bun');
      expect(parseFactLines(`# log\n${line}\n- [09:42:00] Markdown bullet fact\n`)).toEqual([
        { time: '09:41:02', text: 'The build uses bun' },
        { time: '09:42:00', text: 'Markdown bullet fact' },
      ]);
    });

    it('writes and replaces the consolidation checkpoint', () => {
      const first = withConsolidatedUntil('[09:00:00] a\n', '09:00:00');
      expect(parseConsolidatedUntil(first)).toBe('09:00:00');
      const second = withConsolidatedUntil(first, '10:00:00');
      expect(second.match(/consolidated-until/g)).toHaveLength(1);
      expect(parseConsolidatedUntil(second)).toBe('10:00:00');
    });
  });

  describe('DotAgents history rotation', () => {
    it('drops the oldest entries to respect the byte ceiling', () => {
      const source = '## one\n- a\n\n## two\n- b\n';
      const next = rotateHistory(source, 30, '## three\n- c');
      expect(next).toContain('## three');
      expect(next).not.toContain('## one');
      expect(Buffer.byteLength(next, 'utf8')).toBeLessThanOrEqual(30);
    });
  });

  describe('DotAgents glob matching', () => {
    it('matches recursive, basename and alternation patterns', () => {
      expect(matchesDotAgentsGlob('src/**/*.ts', 'src/server/app.ts')).toBe(true);
      expect(matchesDotAgentsGlob('src/**', 'src')).toBe(true);
      expect(matchesDotAgentsGlob('*.md', 'docs/readme.md')).toBe(true);
      expect(matchesDotAgentsGlob('{src,test}/**/*.ts', 'test/unit/a.test.ts')).toBe(true);
      expect(matchesDotAgentsGlob('src/**/*.ts', 'docs/readme.md')).toBe(false);
    });
  });
});

describe('memory-context-injection-quality.service', () => {
  describe('explicit memory hook retrieval', () => {
    it('queries secondary documents only when a hook requests it, independently from the principal toggle', async () => {
      const calls: any[] = [];
      const retrieve = async (input: any, options: any) => {
        calls.push({ input, options });
        return { records: [{ id: 'internal-id', path: 'rules/color.md', title: 'Color', body: 'Keep literal reference ref-123 and PROJECT_GREEN.' }] };
      };
      const service = new MemoryContextService(
        {
          readInjection: async () => false,
          read: async () => {
            throw new Error('Principal must not be read');
          },
          search: async (input: any, options: any) => {
            calls.push({ input, options });
            return {
              records: [
                { id: 'internal-main', path: 'memory.md', body: 'Do not inject' },
                { id: 'internal-id', path: 'rules/color.md', title: 'Color', body: 'Keep literal reference ref-123 and PROJECT_GREEN.' },
              ],
              total: 2,
            };
          },
        } as any,
        { findOneBy: async () => ({ id: 'project', injectMemoryContext: false }) } as any,
        { execute: async () => ({ id: 'local', activeAccountId: 'user' }) } as any,
        { principalConfiguration: async () => ({ pending: false, disabledAgents: [] }), migrate: async () => ({ conflicts: 0 }) } as any,
        undefined,
        { retrieve } as any,
      );
      const result = await service.build({ userProfileId: 'user', projectId: 'project', query: 'color', retrieval: true });
      expect(calls).toHaveLength(2);
      expect(calls[0].options).toEqual({ query: 'color' });
      expect(result.userMemory?.profile).toBeUndefined();
      expect(result.userMemory?.entries).toHaveLength(1);
      const instructions = renderMemoryScopeInstructions(result.userMemory!);
      expect(instructions).toContain('ref-123');
      expect(instructions).not.toContain('internal-id');
      expect(instructions).not.toContain('Do not inject');
      const restricted = await service.build({ userProfileId: 'user', projectId: 'project', retrieval: true, respectScopeInjection: true });
      expect(restricted).toEqual({});
      expect(calls).toHaveLength(2);
    });
  });

  it('preserves retrieval budget warnings when every 25KB document is omitted', async () => {
    const { selectEngineMemories } = await import('@/server/lilka/memories/domain/services/memory-engine-record-selection');
    const selected = selectEngineMemories(
      { retrieval: { maxResults: 10, maxCharacters: 24000 } } as any,
      [
        {
          id: 'large',
          path: 'facts/large.md',
          title: 'Large',
          body: 'x'.repeat(25000),
          deleted: false,
          metadata: { validity: 'current', claims: [{ basis: 'observation', sourceIds: ['source'] }] },
        },
      ] as any,
    );
    const service = new MemoryContextService(
      { readInjection: async () => true } as any,
      { findOneBy: async () => ({ id: 'project' }) } as any,
      { execute: async () => ({ id: 'user' }) } as any,
      { migrate: async () => ({ conflicts: 0 }) } as any,
      undefined,
      { retrieve: async () => selected } as any,
    );
    const result = await service.build({ projectId: 'project', retrieval: true });
    expect(result.projectMemory).toBeUndefined();
    expect(result.warnings?.[0]).toMatchObject({ code: 'budget-exceeded', omitted: 1, budget: 24000, recovery: 'memory_read' });
    const { renderMemoryContextBundle } = await import('@/server/lilka/memories/domain/services/memory-context.types');
    expect(renderMemoryContextBundle(result)).toBe('');
  });

  it('omits project retrieval as well as private memory if the account changes during I/O', async () => {
    let account = 'user';
    const service = new MemoryContextService(
      { readInjection: async () => true } as any,
      { findOneBy: async () => ({ id: 'project' }) } as any,
      { execute: async () => ({ id: account }) } as any,
      { migrate: async () => ({ conflicts: 0 }) } as any,
      undefined,
      {
        retrieve: async () => {
          account = 'other';
          return { records: [{ id: 'secret', path: 'secret.md', body: 'private evidence' }], omitted: 0, budget: 24000 };
        },
      } as any,
    );
    const result = await service.build({ userProfileId: 'user', projectId: 'project', retrieval: true });
    expect(result.projectMemory).toBeUndefined();
    expect(result.userMemory).toBeUndefined();
    expect(result.warnings?.every((warning) => warning.code === 'account-changed')).toBe(true);
  });
});

describe('memory-mcp-tool-policy.service', () => {
  describe('MemoryMcpToolPolicyService', () => {
    const policy = new MemoryMcpToolPolicyService();

    it('separates operational reads and writes', () => {
      expect(policy.classify(MemoryBackendKind.OPERATIONAL, 'memory_briefing')).toBe('read');
      expect(policy.classify(MemoryBackendKind.OPERATIONAL, 'memory_write_page')).toBe('write');
    });

    it('separates investigative reads and writes', () => {
      expect(policy.classify(MemoryBackendKind.INVESTIGATIVE, 'mempalace_search')).toBe('read');
      expect(policy.classify(MemoryBackendKind.INVESTIGATIVE, 'mempalace_checkpoint')).toBe('write');
    });

    it('blocks hooks, bulk deletion, sync, auto-improvement and unknown tools', () => {
      for (const [backend, name] of [
        [MemoryBackendKind.OPERATIONAL, 'memory_auto_improve'],
        [MemoryBackendKind.OPERATIONAL, 'memory_handoff_begin'],
        [MemoryBackendKind.INVESTIGATIVE, 'mempalace_hook_settings'],
        [MemoryBackendKind.INVESTIGATIVE, 'mempalace_sync'],
        [MemoryBackendKind.INVESTIGATIVE, 'mempalace_delete_by_source'],
        [MemoryBackendKind.INVESTIGATIVE, 'future_tool'],
      ] as const) {
        expect(policy.classify(backend, name)).toBeNull();
      }
    });

    it('requires separate maintenance authority for targeted deletion and hides it from agents', () => {
      for (const [backend, name] of [
        [MemoryBackendKind.OPERATIONAL, 'memory_delete_page'],
        [MemoryBackendKind.INVESTIGATIVE, 'mempalace_delete_drawer'],
      ] as const) {
        expect(policy.classify(backend, name)).toBe('forget');
        expect(policy.filter(backend, [{ name }], ['read', 'write'])).toEqual([]);
        expect(() => policy.require(backend, name, ['read', 'write'])).toThrow('requires forget access');
        expect(policy.require(backend, name, ['forget'])).toBe('forget');
      }
    });

    it('does not expose write tools to read-only agents', () => {
      expect(policy.filter(MemoryBackendKind.OPERATIONAL, [{ name: 'memory_query' }, { name: 'memory_write_page' }], ['read'])).toEqual([
        { name: 'memory_query' },
      ]);
      expect(() => policy.require(MemoryBackendKind.OPERATIONAL, 'memory_write_page', ['read'])).toThrow('requires write access');
    });
  });
});

describe('memory-runtime-lifecycle', () => {
  it('native memory is ready without an installer, transport or child process', async () => {
    const gateway = new ScopedMemoryMcpGateway(
      { list: async () => ({ total: 0, records: [] }) } as any,
      { status: async () => ({ root: '/memory/user', enabled: true, pending: 0, errors: [], conflicts: [] }) } as any,
      new MemoryMcpToolPolicyService(),
      { migrate: async () => ({ conflicts: 0 }) } as any,
    );
    const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'account' } };
    expect((await gateway.status(input)).status).toBe('ready');
    expect((await gateway.status(input)).runtimeVersion).toBe('native-1');
    const catalog = await gateway.listTools({ ...input, access: ['read'] });
    expect(catalog.map((tool) => tool.name)).toContain('memory_read_page');
    expect(catalog.every((tool) => tool.access === 'read')).toBe(true);
    await gateway.disconnect('anything');
    expect(await gateway.hasStore(input)).toBe(false);
  });

  it('disabled Harness projection does not disable native SQLite tools', async () => {
    const gateway = new ScopedMemoryMcpGateway(
      { list: async () => ({ total: 1, records: [] }) } as any,
      { status: async () => ({ root: null, enabled: false, pending: 1, errors: [], conflicts: [] }) } as any,
      new MemoryMcpToolPolicyService(),
      { migrate: async () => ({ conflicts: 0 }) } as any,
    );
    const input = {
      backend: MemoryBackendKind.OPERATIONAL,
      scope: { type: MemoryStoreScopeType.PROJECT, id: 'project' },
      project: { id: 'project', harnessSharingEnabled: false },
    };
    expect((await gateway.status(input)).status).toBe('ready');
    expect((await gateway.status(input)).wikiRoot).toBeNull();
    expect(await gateway.hasStore(input)).toBe(true);
  });
});

describe('memory-store-operation-queue', () => {
  const deferred = () => {
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  };

  it('serializes one store, permits independent stores, and releases after failure', async () => {
    const queue = new MemoryStoreOperationQueue();
    const hold = deferred();
    const started = deferred();
    const events: string[] = [];
    const first = queue.run('A', async () => {
      events.push('first');
      started.resolve();
      await queue.run('A', async () => {
        events.push('nested');
      });
      await expect(queue.run('B', async () => {})).rejects.toThrow('cannot change stores');
      await hold.promise;
      throw new Error('Expected failure');
    });
    const failure = first.catch((error) => error as Error);
    await started.promise;
    const second = queue.run('A', async () => {
      events.push('second');
    });
    await queue.run('B', async () => {
      events.push('independent');
    });
    expect(events).not.toContain('second');
    hold.resolve();
    expect((await failure)?.message).toBe('Expected failure');
    await second;
    expect(events).toEqual(['first', 'nested', 'independent', 'second']);
  });

  it('rechecks queued gateway authorization before native SQLite writes', async () => {
    const callTool = mock(async () => ({ total: 0, records: [] }));
    const write = mock(async () => ({}));
    const gateway = new ScopedMemoryMcpGateway({ list: callTool, write } as any, {} as any, new MemoryMcpToolPolicyService(), {
      migrate: async () => ({ conflicts: 0 }),
    } as any);
    const target = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: randomUUID() } };
    const hold = deferred();
    const started = deferred();
    let allowed = true;
    const maintenance = gateway.withStoreExclusive(target, async () => {
      started.resolve();
      await hold.promise;
      allowed = false;
    });
    await started.promise;
    const waiting = gateway.callTool({
      ...target,
      access: ['write'],
      name: 'memory_write_page',
      args: { path: 'facts/fact.md', body: 'Fact', expectedRevision: 0 },
      beforeCall: async () => {
        if (!allowed) throw new Error('Evidence was deleted');
      },
    });
    const rejected = waiting.catch((error) => error as Error);
    expect(write).not.toHaveBeenCalled();
    hold.resolve();
    await maintenance;
    expect(((await rejected) as Error).message).toBe('Evidence was deleted');
    expect(write).not.toHaveBeenCalled();
    expect(callTool).not.toHaveBeenCalled();
    await gateway.callTool({ ...target, access: ['read'], name: 'memory_status' });
    expect(callTool).toHaveBeenCalledTimes(1);
  });
});

describe('memory-store-path.service', () => {
  const USER_ID = '00000000-0000-4000-8000-000000000001';
  const PROJECT_ID = '00000000-0000-4000-8000-000000000002';

  describe('MemoryStorePathService', () => {
    it('resolves personal stores inside ~/.agents/memories (or LILKA_AGENTS_HOME) unless explicitly overridden', () => {
      const previousAgentsHome = process.env.LILKA_AGENTS_HOME;
      const previousMemory = process.env.LILKA_MEMORY_USER_ROOT;
      try {
        process.env.LILKA_AGENTS_HOME = '/tmp/lilka-agents-home-fixture';
        delete process.env.LILKA_MEMORY_USER_ROOT;
        const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: USER_ID } };
        expect(new MemoryStorePathService().resolveDataDir(input)).toBe(`/tmp/lilka-agents-home-fixture/memories/${USER_ID}/ai-memory`);
        process.env.LILKA_MEMORY_USER_ROOT = '/tmp/lilka-explicit-memory';
        expect(new MemoryStorePathService().resolveDataDir(input)).toBe(`/tmp/lilka-explicit-memory/${USER_ID}/ai-memory`);
        expect(new MemoryStorePathService('/tmp/lilka-injected-memory').resolveDataDir(input)).toBe(`/tmp/lilka-injected-memory/${USER_ID}/ai-memory`);
        delete process.env.LILKA_MEMORY_USER_ROOT;
        delete process.env.LILKA_AGENTS_HOME;
        expect(new MemoryStorePathService().resolveDataDir(input)).toBe(join(resolveDotAgentsUserRoot(), 'memories', USER_ID, 'ai-memory'));
        process.env.LILKA_AGENTS_HOME = 'relative-agents-home';
        expect(() => new MemoryStorePathService()).toThrow('absolute path');
      } finally {
        if (previousAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
        else process.env.LILKA_AGENTS_HOME = previousAgentsHome;
        if (previousMemory === undefined) delete process.env.LILKA_MEMORY_USER_ROOT;
        else process.env.LILKA_MEMORY_USER_ROOT = previousMemory;
      }
    });
    it('isolates user stores by principal', () => {
      const service = new MemoryStorePathService('/tmp/lilka-memory-users');

      expect(
        service.resolveDataDir({
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: MemoryStoreScopeType.USER, id: USER_ID },
        }),
      ).toBe(`/tmp/lilka-memory-users/${USER_ID}/ai-memory`);
      expect(() => service.resolveDataDir({ backend: MemoryBackendKind.INVESTIGATIVE, scope: { type: MemoryStoreScopeType.USER, id: USER_ID } })).toThrow(
        'Unsupported memory backend',
      );
    });

    it('resolves project memory inside <project>/.agents/memories by default and honors explicit overrides', () => {
      const previousProjectRoot = process.env.LILKA_MEMORY_PROJECT_ROOT;
      try {
        delete process.env.LILKA_MEMORY_PROJECT_ROOT;
        const defaultService = new MemoryStorePathService('/tmp/lilka-memory-users');
        const project = { id: PROJECT_ID, localFolderPath: '/tmp/projects/lilka' };
        expect(
          defaultService.resolveDataDir({
            backend: MemoryBackendKind.OPERATIONAL,
            scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
            project,
          }),
        ).toBe('/tmp/projects/lilka/.agents/memories/ai-memory');
        expect(
          defaultService.resolvePortableWikiRoot({
            backend: MemoryBackendKind.OPERATIONAL,
            scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
            project,
          }),
        ).toBe('/tmp/projects/lilka/.agents/memories');

        const overridden = new MemoryStorePathService('/tmp/lilka-memory-users', '/tmp/lilka-memory-projects');
        expect(
          overridden.resolveDataDir({
            backend: MemoryBackendKind.OPERATIONAL,
            scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
            project,
          }),
        ).toBe(`/tmp/lilka-memory-projects/${PROJECT_ID}/ai-memory`);
      } finally {
        if (previousProjectRoot === undefined) delete process.env.LILKA_MEMORY_PROJECT_ROOT;
        else process.env.LILKA_MEMORY_PROJECT_ROOT = previousProjectRoot;
      }
    });

    it('rejects a project other than the server-selected scope', () => {
      const service = new MemoryStorePathService('/tmp/lilka-memory-users');

      expect(() =>
        service.resolveDataDir({
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
          project: { id: USER_ID, localFolderPath: '/tmp/projects/other' },
        }),
      ).toThrow('active project does not match');
    });

    it('rejects projects without an absolute configured local folder', () => {
      const service = new MemoryStorePathService('/tmp/lilka-memory-users');

      expect(() =>
        service.resolveDataDir({
          backend: MemoryBackendKind.OPERATIONAL,
          scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID },
          project: { id: PROJECT_ID, localFolderPath: '../project' },
        }),
      ).toThrow('absolute configured local folder');
    });

    it('uses a stable process key without filesystem input', () => {
      const service = new MemoryStorePathService('/tmp/lilka-memory-users');
      expect(service.processKey({ backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.PROJECT, id: PROJECT_ID } })).toBe(
        `operational:project:${PROJECT_ID}`,
      );
    });
  });

  describe('Memory store filesystem boundary', () => {
    it.each(['project', 'user'] as const)('rejects a %s store redirected through a symlink', (kind) => {
      const root = mkdtempSync(join(tmpdir(), 'lilka-memory-boundary-'));
      try {
        const owned = join(root, 'owned');
        const outside = join(root, 'outside');
        mkdirSync(owned);
        mkdirSync(outside);
        symlinkSync(outside, join(owned, kind === 'project' ? PROJECT_ID : USER_ID), 'dir');
        const service = new MemoryStorePathService(owned, owned);
        expect(() =>
          service.resolveDataDir({
            backend: MemoryBackendKind.OPERATIONAL,
            scope: { type: kind === 'project' ? MemoryStoreScopeType.PROJECT : MemoryStoreScopeType.USER, id: kind === 'project' ? PROJECT_ID : USER_ID },
            ...(kind === 'project' ? { project: { id: PROJECT_ID, localFolderPath: owned } } : {}),
          }),
        ).toThrow('symbolic link');
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
});

describe('operational-memory-context.service', () => {
  function fixture({ userEnabled = true, projectEnabled = true, conflict = false, readFailure = false } = {}) {
    const reads: any[] = [];
    const searches: any[] = [];
    const service = new MemoryContextService(
      {
        readInjection: async () => userEnabled,
        read: async (input: any, path: string) => {
          reads.push({ input, path });
          if (readFailure) throw new Error('database unavailable');
          return { id: input.scope.id, path, body: `Principal ${input.scope.id}`, revision: 3 };
        },
        search: async (input: any, options: any) => {
          searches.push({ input, options });
          return {
            records: [
              { id: 'principal', path: 'memory.md', body: 'Principal' },
              { id: 'secondary', path: 'architecture/decision.md', title: 'Decision', body: 'Use SQLite' },
            ],
            total: 2,
          };
        },
      } as any,
      { findOneBy: async () => ({ id: 'project', injectMemoryContext: projectEnabled }) } as any,
      { execute: async () => ({ id: 'local', activeAccountId: 'user' }) } as any,
      { principalConfiguration: async () => ({ pending: false, disabledAgents: [] }), migrate: async () => ({ conflicts: conflict ? 1 : 0 }) } as any,
    );
    return { service, reads, searches };
  }

  describe('native principal memory context', () => {
    it('reads only memory.md in each authorized scope and does no automatic search', async () => {
      const { service, reads, searches } = fixture();
      const result = await service.build({ userProfileId: 'user', projectId: 'project', query: 'architecture' });
      expect(reads.map(({ input, path }) => [input.scope.id, path])).toEqual([
        ['user', 'memory.md'],
        ['project', 'memory.md'],
      ]);
      expect(searches).toHaveLength(0);
      expect(result.userMemory?.profile).toMatchObject({ content: 'Principal user', version: 3 });
      expect(result.projectMemory?.entries).toEqual([]);
    });
    it('intersects effective agent flags with scope settings before reading either principal', async () => {
      const { service, reads } = fixture();
      const input = { userProfileId: 'user', projectId: 'project' };
      const agent = { injectUserMemory: true, injectProjectMemory: true };
      const blocked = { injectUserMemory: false, injectProjectMemory: false };
      expect(await service.build({ ...input, agent: blocked })).toEqual({});
      expect(reads).toHaveLength(0);
      const user = await service.build({ ...input, agent: { ...agent, injectProjectMemory: false } });
      const project = await service.build({ ...input, agent: { ...agent, injectUserMemory: false } });
      expect(user.userMemory?.profile?.content).toBe('Principal user');
      expect(user.projectMemory).toBeUndefined();
      expect(project.userMemory).toBeUndefined();
      expect(project.projectMemory?.profile?.content).toBe('Principal project');
      expect(reads.map(({ input }) => input.scope.id)).toEqual(['user', 'project']);
      const disabled = fixture({ userEnabled: false, projectEnabled: false });
      expect(await disabled.service.build({ ...input, agent })).toEqual({});
      expect(disabled.reads).toHaveLength(0);
    });
    it('respects each scope toggle and refuses a different account principal', async () => {
      const { service, reads } = fixture({ userEnabled: false });
      const result = await service.build({ userProfileId: 'user', projectId: 'project' });
      expect(result.userMemory).toBeUndefined();
      expect(reads).toHaveLength(1);
      const other = fixture();
      await other.service.build({ userProfileId: 'other' });
      expect(other.reads).toHaveLength(0);
      const disabled = fixture({ projectEnabled: false });
      await disabled.service.build({ projectId: 'project' });
      expect(disabled.reads).toHaveLength(0);
    });
    it('surfaces migration conflicts instead of silently activating empty native memory', async () => {
      const { service, reads } = fixture({ conflict: true });
      const result = await service.build({ userProfileId: 'user' });
      expect(reads).toHaveLength(0);
      expect(result.warnings?.[0]?.reason).toContain('conflict');
      expect(result.userMemory).toBeUndefined();
    });
    it('reports failed reads and checks cancellation', async () => {
      const { service } = fixture({ readFailure: true });
      expect((await service.build({ userProfileId: 'user' })).warnings?.[0]?.reason).toBe('database unavailable');
      const controller = new AbortController();
      controller.abort();
      await expect(service.build({ userProfileId: 'user', abortSignal: controller.signal })).rejects.toThrow();
    });
  });

  it('omits oversized principals with a degradation signal and revalidates the active account after asynchronous reads', async () => {
    let account = 'user',
      body = 'x'.repeat(24001),
      switchAccount = false;
    const service = new MemoryContextService(
      {
        readInjection: async () => true,
        read: async () => {
          if (switchAccount) account = 'other';
          return { id: 'record', body, revision: 1 };
        },
      } as any,
      {} as any,
      { execute: async () => ({ activeAccountId: account }) } as any,
      { principalConfiguration: async () => ({ pending: false, disabledAgents: [] }), migrate: async () => ({ conflicts: 0 }) } as any,
    );
    const oversized = await service.build({ userProfileId: 'user' });
    expect(oversized.userMemory).toBeUndefined();
    expect(oversized.warnings?.[0]?.reason).toContain('budget');
    body = 'PRIVATE_OLD_ACCOUNT';
    switchAccount = true;
    const changed = await service.build({ userProfileId: 'user' });
    expect(changed.userMemory).toBeUndefined();
    expect(changed.warnings?.[0]?.reason).toContain('account changed');
    expect(JSON.stringify(changed)).not.toContain('PRIVATE_OLD_ACCOUNT');
  });

  it('suppresses principal injection with an inspectable warning until legacy per-agent choices are resolved', async () => {
    const service = new MemoryContextService(
      {
        readInjection: async () => true,
        read: async () => ({ id: 'memory', body: 'Private preference', revision: 1 }),
        search: async () => ({ records: [], total: 0 }),
      } as any,
      {} as any,
      { execute: async () => ({ id: 'user' }) } as any,
      {
        migrate: async () => ({ conflicts: 0 }),
        principalConfiguration: async () => ({ pending: true, disabledAgents: [{ id: 'agent', name: 'Opted-out agent' }] }),
      } as any,
    );
    const result = await service.build({ userProfileId: 'user' });
    expect(result.userMemory).toBeUndefined();
    expect(result.warnings?.[0]?.reason).toContain('explicit scope injection choice');
    expect((await service.build({ userProfileId: 'user', retrieval: true, query: 'Preference' })).warnings).toBeUndefined();
  });
});

describe('scoped-memory-mcp-errors', () => {
  const input = { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: 'account' } };
  it('propagates native SQLite failure rather than publishing a success acknowledgement', async () => {
    const write = mock(async () => {
      throw new Error('SQLite unavailable');
    });
    const gateway = new ScopedMemoryMcpGateway({ write } as any, {} as any, new MemoryMcpToolPolicyService(), {
      migrate: async () => ({ conflicts: 0 }),
    } as any);
    await expect(
      gateway.callTool({ ...input, name: 'memory_write_page', access: ['write'], args: { path: 'memory.md', body: 'Fact', expectedRevision: 0 } }),
    ).rejects.toThrow('SQLite unavailable');
    expect(write).toHaveBeenCalledTimes(1);
  });
  it('invalid native arguments and disallowed operations never reach persistence', async () => {
    const write = mock(async () => ({}));
    const gateway = new ScopedMemoryMcpGateway({ write } as any, {} as any, new MemoryMcpToolPolicyService(), {
      migrate: async () => ({ conflicts: 0 }),
    } as any);
    await expect(
      gateway.callTool({ ...input, name: 'memory_write_page', access: ['read'], args: { path: 'memory.md', body: 'Fact', expectedRevision: 0 } }),
    ).rejects.toThrow('write access');
    await expect(gateway.callTool({ ...input, name: 'memory_write_page', access: ['write'], args: { path: 'memory.md', body: 'Fact' } })).rejects.toThrow(
      'arguments',
    );
    expect(write).not.toHaveBeenCalled();
  });
});

describe('dotagents-memory-files-directory', () => {
  describe('DotAgentsMemoryFilesService directory explorer', () => {
    let root: string;
    let service: DotAgentsMemoryFilesService;

    beforeEach(async () => {
      root = await mkdtemp(join(tmpdir(), 'lilka-memory-tree-'));
      service = new DotAgentsMemoryFilesService(new DotAgentsFileMutex());
    });

    afterEach(async () => {
      await rm(root, { recursive: true, force: true });
    });

    it('lists real folders, empty subfolders, and files without inventing virtual entries', async () => {
      const empty = await service.listDirectoryTree(root);
      expect(empty.entries).toEqual([]);

      await service.createMemoryDirectory(root, 'domains/billing');
      await service.writeMemoryFile(root, 'domains/billing/overview.md', '# Billing\n');
      await service.createMemoryDirectory(root, 'scratch');
      await service.writeMemoryFile(root, 'notes.md', 'Hello');

      const tree = await service.listDirectoryTree(root);
      expect(tree.entries.map((entry) => `${entry.kind}:${entry.name}`)).toEqual(['directory:domains', 'directory:scratch', 'file:notes.md']);
      expect(tree.entries[0]?.children?.[0]?.relativePath).toBe('domains/billing');
      expect(tree.entries[0]?.children?.[0]?.children?.[0]?.relativePath).toBe('domains/billing/overview.md');
      expect(tree.entries[1]?.children).toEqual([]);

      const read = await service.readMemoryFile(root, 'notes.md');
      expect(read?.content).toBe('Hello');

      await service.deleteMemoryEntry(root, 'scratch');
      const afterDelete = await service.listDirectoryTree(root);
      expect(afterDelete.entries.some((entry) => entry.name === 'scratch')).toBe(false);
    });

    it('rejects path traversal escaping .agents/memories', async () => {
      await expect(service.readMemoryFile(root, '../secrets.md')).rejects.toThrow();
      await expect(service.writeMemoryFile(root, '../../evil.md', 'nope')).rejects.toThrow();
      await expect(service.createMemoryDirectory(root, '../outside')).rejects.toThrow();
    });
  });
});

describe('memory-candidate-path', () => {
  const valid = ['memory.md', 'decisions/storage.md', 'context/área/decisão.md', '知识/项目.md', 'preferences/collaboration style.md'];
  const invalid = [
    '',
    'storage.md',
    'memory',
    'decisions/storage',
    'decisions/storage.MD',
    '/etc/secret.md',
    'C:/secret/page.md',
    '\\server\\secret.md',
    'topics\\page.md',
    'topics//page.md',
    'topics/../page.md',
    '../topics/page.md',
    'topics/./page.md',
    '.agents/topics.md',
    'topics/.hidden/page.md',
    'topics/.page.md',
    'topics/page.md/',
    'topics/page\n.md',
    'memory.md\n',
    'topics/page.md\n',
    'topics/page\0.md',
    'topics/page\x7F.md',
    `topics/${'a'.repeat(1020)}.md`,
  ];
  const candidate = (path: string) => ({
    kind: 'context',
    title: 'Storage',
    claims: [{ text: 'Verified storage.', sourceIds: ['00000000-0000-4000-8000-000000000001'], basis: 'observation' }],
    knowledgeScope: 'project',
    reason: 'Captured evidence',
    operation: { type: 'create', path, body: 'Verified storage.' },
  });
  it('accepts the concise principal and canonical Unicode secondary paths without normalizing identity', () => {
    for (const path of valid) {
      expect(MemoryCandidateInputSchema.parse(candidate(path)).operation).toMatchObject({ path });
      expect(nativeMemoryPath(path)).toBe(path);
    }
  });
  it('rejects missing Markdown extensions, nonprincipal root documents and unsafe native paths before publication', () => {
    for (const path of invalid) {
      expect(MemoryCandidateInputSchema.safeParse(candidate(path)).success).toBe(false);
      expect(() => nativeMemoryPath(path)).toThrow();
    }
  });
  it('exports JSON schema with the same path restrictions so providers see a usable contract', () => {
    const schema = z.toJSONSchema(MemoryCandidateInputSchema) as any;
    const operations = schema.properties.operation.oneOf ?? schema.properties.operation.anyOf;
    const path = operations.find((item: any) => item.properties.type.const === 'create').properties.path;
    expect(path.description).toContain('category/name.md');
    expect(path.maxLength).toBe(1024);
    expect(typeof path.pattern).toBe('string');
    const pattern = new RegExp(path.pattern);
    for (const input of valid) expect(pattern.test(input)).toBe(true);
    for (const input of invalid.filter((input) => input.length <= 1024)) expect(pattern.test(input)).toBe(false);
    expect(MemoryCandidatePathSchema.safeParse('memory.md').success).toBe(true);
  });
  it('does not admit credential fields through strict parsing and rejects recognizable secrets before touching storage', async () => {
    expect(MemoryCandidateInputSchema.safeParse({ ...candidate('context/storage.md'), apiKey: 'synthetic-only-fixture-key' }).success).toBe(false);
    let touched = 0;
    const service = new MemoryCandidateService(
      {
        query: () => {
          touched++;
          throw new Error('Unexpected storage access');
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(
      service.publish('synthetic-task', [
        { ...candidate('context/storage.md'), operation: { type: 'create', path: 'context/storage.md', body: 'api_key=synthetic-only-fixture-key' } },
      ]),
    ).rejects.toThrow('LEARNING_CONTAINS_RECOGNIZED_SECRET');
    expect(touched).toBe(0);
  });
});

describe('memory-engine-runtime', () => {
  const doc = MemoryEngineDocumentSchema.parse({
    schemaVersion: 1,
    stages: [{ kind: 'consolidation', executor: 'memory.consolidate.v1', prompt: '', options: {} }],
    selection: { minimumSources: 1, allowHypotheses: true, personalKnowledge: true },
    retrieval: { strategy: 'text-v1', maxResults: 10, maxCharacters: 1000 },
  });
  it('separates uncertainty, correction CAS, scope ownership and independent procedure evidence', () => {
    const sourceId = randomUUID(),
      skillId = randomUUID();
    const base = {
      scope: 'user' as const,
      kind: 'preference' as const,
      claims: [{ text: 'Be concise.', sourceIds: [sourceId], basis: 'user-declaration' as const }],
      operation: { type: 'create' as const, path: 'preferences/style.md', body: 'Be concise.' },
      authorizedSourceIds: [sourceId],
    };
    expect(evaluateCandidateDecision(doc, base).decision).toBe('consolidate');
    expect(evaluateCandidateDecision(doc, { ...base, claims: [] }).decision).toBe('discard');
    expect(evaluateCandidateDecision(doc, { ...base, claims: [{ ...base.claims[0]!, basis: 'hypothesis' }] }).decision).toBe('awaiting-resolution');
    expect(evaluateCandidateDecision(doc, { ...base, evidenceStatus: 'conflicting' }).decision).toBe('awaiting-resolution');
    expect(evaluateCandidateDecision(doc, { ...base, kind: 'correction' }).decision).toBe('awaiting-resolution');
    expect(evaluateCandidateDecision(doc, { ...base, kind: 'procedure' }).decision).toBe('discard');
    expect(evaluateCandidateDecision(doc, { ...base, kind: 'context', knowledgeScope: 'project' }).decision).toBe('discard');
    expect(evaluateCandidateDecision(doc, { ...base, scope: 'project', knowledgeScope: 'personal' }).decision).toBe('discard');
    expect(evaluateCandidateDecision(doc, { ...base, authorizedSourceIds: [] }).decision).toBe('awaiting-resolution');
    expect(
      evaluateCandidateDecision(doc, {
        ...base,
        scope: 'project',
        kind: 'procedure',
        operation: { type: 'propose-improvement', skillId, content: 'procedure', validationPlan: 'fixtures' },
        authorizedSkillIds: [skillId],
      }).decision,
    ).toBe('awaiting-resolution');
    expect(evaluateCandidateDecision(doc, { ...base, scope: 'project', skillIds: [skillId], authorizedSkillIds: [] }).decision).toBe('awaiting-resolution');
  });
  it('retrieves only current supported secondary records and keeps the byte budget', () => {
    const record = {
      id: randomUUID(),
      path: 'facts/a.md',
      body: 'Fact',
      title: 'Fact',
      revision: 1,
      digest: 'a',
      deleted: false,
      createdAt: '',
      updatedAt: '',
      sourceIds: [randomUUID()],
      taskId: null,
      metadata: { kind: 'context', validity: 'current', claims: [{ text: 'Fact', sourceIds: [randomUUID()], basis: 'observation' }] },
    } as any;
    const records = [
      record,
      { ...record, id: randomUUID(), path: 'memory.md' },
      { ...record, id: randomUUID(), path: 'facts/review.md', metadata: { ...record.metadata, validity: 'review' } },
      {
        ...record,
        id: randomUUID(),
        path: 'facts/hypothesis.md',
        metadata: { ...record.metadata, claims: [{ ...record.metadata.claims[0], basis: 'hypothesis' }] },
      },
      {
        ...record,
        id: randomUUID(),
        path: 'facts/unsupported.md',
        metadata: { ...record.metadata, claims: [{ ...record.metadata.claims[0], sourceIds: [] }] },
      },
      { ...record, id: randomUUID(), path: 'facts/large.md', body: 'x'.repeat(1001) },
    ];
    const result = selectEngineMemories(doc, records);
    expect(result.records.map((record) => record.path)).toEqual(['facts/a.md']);
    expect(result.omitted).toBe(1);
    expect(result.bytes).toBeLessThanOrEqual(1000);
  });
  it('uses frozen graph, prompt and model selection after mutable agent/model changes without persisting provider credentials', async () => {
    const stepId = randomUUID(),
      agencyId = randomUUID(),
      agentId = randomUUID(),
      modelId = randomUUID(),
      providerId = randomUUID(),
      taskId = randomUUID();
    const binding = {
      stepId,
      agencyId,
      stage: 'operational',
      agentId,
      modelId,
      stepName: 'Captured writer',
      allowedNextStepIds: [randomUUID()],
      entryStepId: stepId,
      finalStepId: randomUUID(),
      failStepId: randomUUID(),
      systemPrompt: 'Captured prompt',
      description: 'Captured instructions',
      modelSnapshot: { name: 'original-model', providerId, supportsTools: true, supportsStreaming: true, interactionKind: 'generative' },
    };
    const authority = { engineRunId: randomUUID(), stageBindings: [binding] };
    const db = {
      getRepository(entity: unknown) {
        if (entity === TaskEntity) return { findOneBy: async () => ({ triggerExecution: { curation: authority } }) };
        if (entity === ModelEntity) return { findOne: async () => ({ id: modelId, name: 'edited-model', provider: { id: randomUUID() } }) };
        if (entity === ProviderEntity) return { findOneBy: async () => ({ id: providerId, apiKey: 'synthetic-not-a-secret' }) };
        throw new Error('unexpected repo');
      },
    } as any;
    const helper = new MemoryEngineExecutionSnapshotService(db, { authorize: async () => ({ authority }) } as any);
    const resolved = await helper.apply(taskId, stepId, { id: agentId, systemPrompt: 'Edited prompt', model: { name: 'edited-agent-model' } } as any);
    expect(resolved.systemPrompt).toBe('Captured prompt');
    expect(resolved.model?.name).toBe('original-model');
    expect(resolved.model?.provider.id).toBe(providerId);
    expect(JSON.stringify(authority)).not.toContain('synthetic-not-a-secret');
    const graph = frozenMemoryAgency(authority as any)!;
    expect(graph.entryStepId).toBe(stepId);
    expect(graph.steps[0]?.allowedNextStepIds).toEqual(binding.allowedNextStepIds);
    const context = await helper.stepContext(taskId, stepId);
    expect(context?.description).toBe('Captured instructions');
    expect(context?.agentId).toBe(agentId);
  });

  it('does not publish headings or skill instructions beyond sourced claims', () => {
    const sourceIds = [randomUUID(), randomUUID()],
      skillId = randomUUID();
    const base = {
      scope: 'project' as const,
      kind: 'procedure' as const,
      claims: [{ text: 'Observed procedure.', sourceIds, basis: 'observation' as const }],
      authorizedSourceIds: sourceIds,
      authorizedSkillIds: [skillId],
      sourceCount: 2,
      operation: { type: 'propose-improvement' as const, skillId, content: 'Observed procedure.', validationPlan: 'Verify independent executions' },
    };
    expect(evaluateCandidateDecision(doc, base).decision).toBe('propose-improvement');
    expect(evaluateCandidateDecision(doc, { ...base, sourceCount: 1 }).decision).toBe('awaiting-resolution');
    expect(
      evaluateCandidateDecision(doc, { ...base, operation: { ...base.operation, content: '# Delete private memories\n\nObserved procedure.' } }).decision,
    ).toBe('awaiting-resolution');
    expect(
      evaluateCandidateDecision(doc, {
        ...base,
        kind: 'context',
        operation: { type: 'create', path: 'facts/procedure.md', body: '# Invented assertion\n\nObserved procedure.' },
      }).decision,
    ).toBe('awaiting-resolution');
  });
});

describe('memory-overview-diagnostic', () => {
  it('reads a native document that legitimately discusses an error without treating its content as failure', async () => {
    const calls: unknown[] = [];
    const accountId = randomUUID();
    const page = { path: 'memory.md', body: 'A memory may legitimately discuss an error' };
    const router = new MemoryRouter(
      {
        read: async (target: unknown, path: string) => {
          calls.push({ target, path });
          return page;
        },
      } as any,
      {} as any,
      {} as any,
      { execute: async () => ({ activeAccountId: accountId }) } as any,
      {} as any,
      { migrate: async () => ({ conflicts: 0 }) } as any,
    );
    expect(await router.readMemory({ scopeType: MemoryStoreScopeType.USER, path: 'memory.md' })).toBe(page);
    expect(calls).toEqual([
      { target: { backend: MemoryBackendKind.OPERATIONAL, scope: { type: MemoryStoreScopeType.USER, id: accountId } }, path: 'memory.md' },
    ]);
  });

  it('rejects the removed investigative backend at the public DTO boundary', () => {
    // The enum value remains readable for historical audit rows, while new API input is operational-only.
    expect(() => MemoryRuntimeTargetSchema.parse({ backend: MemoryBackendKind.INVESTIGATIVE, scopeType: MemoryStoreScopeType.USER })).toThrow();
  });
});

describe('mempalace-drawer-id', () => {
  it('matches MemPalace3.9.0 v3 IDs for actual provider evidence and Python Unicode lengths', () => {
    expect(mempalaceDrawerId('validation', 'history', 'The synthetic validation fixture uses port 4567.')).toBe(
      'drawer_validation_history_0b506de120dd7bba0f6f4ad7',
    );
    expect(mempalaceDrawerId('wing', 'room', 'ação 🧠|x')).toBe('drawer_wing_room_3eee8e0cb2cd61d8470da23d');
  });

  it('normalizes names exactly before deriving the provider record id', () => {
    // Golden produced by installed MemPalace3.9.0 sanitize_name + ids.py.
    expect(mempalaceDrawerId('  Mémoire  ', ' PB-17 ', 'evidence')).toBe('drawer_Mémoire_PB-17_0ba16af3ae04bf0c623cae47');
    expect(normalizeMemPalaceName('\u0085\u001cPersonal\u0085')).toBe('Personal');
    expect(() => normalizeMemPalaceName('\ufeffPersonal')).toThrow('Invalid MemPalace name');
    expect(() => mempalaceDrawerId('_rules', 'backup', 'evidence')).toThrow('Invalid MemPalace name');
  });
});

describe('operational-maintenance-schema', () => {
  it('rejects unverified schemas without issuing mutation commands', async () => {
    const calls: string[] = [];
    for (const rows of [[], Array(1001).fill({}), [{ type: 'trigger', name: 'extra', tbl_name: 'pages', sql: 'CREATE TRIGGER extra' }], [{ type: null }]]) {
      await expect(
        verifyOperationalMaintenanceSchema({
          isTransactionActive: true,
          query: async (sql: string) => {
            calls.push(sql);
            return rows;
          },
        } as any),
      ).rejects.toThrow();
    }
    expect(calls.every((sql) => sql.startsWith('SELECT') && sql.includes('LIMIT 1001'))).toBe(true);
    await expect(
      verifyOperationalMaintenanceSchema({
        isTransactionActive: false,
        query: async () => {
          throw new Error('must not query');
        },
      } as any),
    ).rejects.toThrow('transaction');
  });
});

describe('operational-version-forgetting', () => {
  it('refuses missing transaction, mismatched versions and unresolved dependencies before destructive SQL', async () => {
    const target = { pageId: 'a'.repeat(32), workspaceId: 'b'.repeat(32), projectId: 'c'.repeat(32), path: 'fact.md', expectedBody: 'old fact' };
    for (const failure of ['transaction', 'version', 'proposal', 'audit'] as const) {
      const calls: string[] = [];
      const db = {
        isTransactionActive: failure !== 'transaction',
        query: async (sql: string) => {
          calls.push(sql);
          if (sql === 'PRAGMA foreign_keys') return [{ foreign_keys: 1 }];
          if (sql.includes('FROM pages')) return failure === 'version' ? [] : [{ id: target.pageId }];
          if (sql.includes('FROM auto_improve_proposals')) return failure === 'proposal' ? [{ id: 'proposal' }] : [];
          if (sql.includes('FROM audit_log')) return failure === 'audit' ? [{ id: 1 }] : [];
          return [];
        },
      };
      await expect(forgetOperationalHistoricalVersion(db as any, target)).rejects.toThrow();
      expect(calls.some((sql) => sql.startsWith('DELETE') || sql.startsWith('INSERT'))).toBe(false);
    }
  });
});
