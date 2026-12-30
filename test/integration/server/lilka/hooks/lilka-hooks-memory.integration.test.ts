import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '@/cli/main';
import { ScopedLifecycleSink } from '@/server/lilka/hooks/application/runtime/scoped-lifecycle-sink';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { DotAgentsTsHookExecutorService } from '@/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service';
import { DotAgentsHooksSeed } from '@/server/lilka/hooks/outbound/migration/dotagents-hooks.seed';
import { LILKA_HOOKS_PACK_SLUG } from '@/server/lilka/hooks/outbound/packs/lilka-hooks';
import { importExternalMemories } from '@/server/lilka/memories/domain/services/dotagents-external-memory-import.service';
import { HookContentStore } from '@/server/lilka/messages/domain/services/hook-content-store';
import { ScopedConversationContextPlanExecutor } from '@/server/lilka/messages/outbound/adapters/scoped-conversation-context-plan.executor';
import { ToolSetBuilderAdapter } from '@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter';
import { DotAgentsSdkSyncService, importDotAgentsModule } from '@/server/shared/dotagents';
import { PortableAgentCodec } from '@/server/shared/portable/portable-resource.codecs';
import type { DotAgentsContext } from '@/shared/dotagents-sdk';
import { runImportMemoryScript } from '../../../../../scripts/import-memory';

const tempDirs: string[] = [];
const originalAgentsHome = process.env.LILKA_AGENTS_HOME;
const originalLilkaInternal = process.env.LILKA_INTERNAL;
const originalDotAgentsInternal = process.env.DOTAGENTS_INTERNAL;

async function createTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  if (originalAgentsHome === undefined) delete process.env.LILKA_AGENTS_HOME;
  else process.env.LILKA_AGENTS_HOME = originalAgentsHome;
  if (originalLilkaInternal === undefined) delete process.env.LILKA_INTERNAL;
  else process.env.LILKA_INTERNAL = originalLilkaInternal;
  if (originalDotAgentsInternal === undefined) delete process.env.DOTAGENTS_INTERNAL;
  else process.env.DOTAGENTS_INTERNAL = originalDotAgentsInternal;

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

interface TestHarnessFixture {
  userRoot: string;
  projectWorkspace: string;
  subprojectDir: string;
  loader: DotAgentsHookLoaderService;
  executor: DotAgentsTsHookExecutorService;
  fakeDataSource: Record<string, unknown>;
}

async function setupLilkaHooksFixture(options?: {
  supportModelResponder?: (prompt: string, system?: string) => string;
  userName?: string;
}): Promise<TestHarnessFixture> {
  const userRoot = await createTempDir('lilka-hooks-user-');
  const projectWorkspace = await createTempDir('lilka-hooks-project-');
  const subprojectDir = join(projectWorkspace, 'packages', 'payments');
  await mkdir(subprojectDir, { recursive: true });
  process.env.LILKA_AGENTS_HOME = userRoot;

  const fakeDataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) =>
        id === 'proj-1'
          ? {
              id: 'proj-1',
              localFolderPath: projectWorkspace,
              subprojects: [{ name: 'payments', path: 'packages/payments' }],
            }
          : null,
      findOne: async () => ({ id: 'agent-1', name: 'lilkagent' }),
      find: async () => [],
    }),
  };

  const sdkSync = new DotAgentsSdkSyncService();
  const loader = new DotAgentsHookLoaderService(fakeDataSource as never, sdkSync);
  const seed = new DotAgentsHooksSeed(loader, sdkSync);
  await seed.runBootstrap();

  const agentDir = join(projectWorkspace, '.agents', 'agents', 'lilkagent');
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, 'AGENT.md'), '---\nschema: 1\nname: lilkagent\ndescription: Primary assistant\n---\nYou are Lilka.\n', 'utf8');
  await loader.writeAgentBindings({
    projectId: 'proj-1',
    agentName: 'lilkagent',
    hookPack: LILKA_HOOKS_PACK_SLUG,
  });

  const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };
  const contextFactory = {
    build: async (input: {
      projectId?: string | null;
      projectRoot?: string | null;
      agentsRoot: string;
      cwd?: string | null;
      conversationId?: string | null;
      runId?: string | null;
    }): Promise<DotAgentsContext<Record<string, unknown>>> => ({
      model: options?.supportModelResponder
        ? {
            id: 'test/model',
            provider: 'test',
            generateText: async ({ prompt, system }) => ({ text: options.supportModelResponder!(prompt ?? '', system) }),
            generateObject: async ({ schema }) => ({ object: schema.parse({}) }),
          }
        : {
            id: 'unconfigured',
            provider: 'none',
            generateText: async () => {
              throw new Error('unconfigured');
            },
            generateObject: async () => {
              throw new Error('unconfigured');
            },
          },
      ...(options?.supportModelResponder
        ? {
            supportModel: {
              id: 'test/support',
              provider: 'test',
              generateText: async ({ prompt, system }) => ({ text: options.supportModelResponder!(prompt ?? '', system) }),
              generateObject: async ({ schema }) => ({ object: schema.parse({}) }),
            },
          }
        : {}),
      actor: { kind: 'agent', id: 'agent-1', name: 'lilkagent', depth: 0 },
      workspace: {
        projectId: input.projectId ?? null,
        projectRoot: input.projectRoot ?? projectWorkspace,
        agentsRoot: join(projectWorkspace, '.agents'),
        globalAgentsRoot: userRoot,
        cwd: input.cwd ?? projectWorkspace,
        subprojects: [{ name: 'payments', path: 'packages/payments', root: subprojectDir }],
      },
      session: {
        runId: input.runId ?? 'run-1',
        conversationId: input.conversationId ?? 'conv-1',
        taskId: null,
        principal: 'user-1',
        userName: options?.userName ?? 'Caleul Silva',
      },
      log: logger,
      host: {},
    }),
  };

  const executor = new DotAgentsTsHookExecutorService(logger as never, loader, contextFactory as never, fakeDataSource as never);

  return { userRoot, projectWorkspace, subprojectDir, loader, executor, fakeDataSource };
}

describe('lilka-hooks native DotAgents memory & skills lifecycle (v2)', () => {
  it('registers lilka-hooks v2.0.0 natively, upgrades older pack versions cleanly, and preserves hook_pack in PortableAgentCodec', async () => {
    const fixture = await setupLilkaHooksFixture();

    expect(existsSync(join(fixture.userRoot, 'hooks', 'lilka-hooks', 'index.ts'))).toBe(true);
    expect(existsSync(join(fixture.userRoot, 'hooks', 'lilka-hooks', '_prompts.ts'))).toBe(true);
    expect(existsSync(join(fixture.userRoot, 'hooks', 'lilka-hooks', '_skills.ts'))).toBe(true);
    expect(existsSync(join(fixture.userRoot, 'hooks', 'lilka-hooks', '_work-memory.ts'))).toBe(true);
    expect(existsSync(join(fixture.userRoot, 'hooks', 'lilka-hooks', 'pack.json'))).toBe(false);

    const packs = await fixture.loader.listPacks('proj-1');
    const lilkaPack = packs.packs.find((pack) => pack.slug === LILKA_HOOKS_PACK_SLUG);
    expect(lilkaPack).toBeDefined();
    expect(lilkaPack?.definition.version).toBe('2.0.0');
    expect(lilkaPack?.hooks.map((hook) => hook.slug).sort()).toEqual([
      'capture_eval_signal',
      'compact_reset_cache',
      'consolidate_evals',
      'consolidate_memory',
      'context_history_pruner',
      'extract_tool_facts',
      'guard_destructive_shell',
      'pre_compact_reset_cache',
      'pre_tool_memory_guard',
      'recommend_eval_on_change',
      'session_context_injection',
      'session_reset_cache',
      'stop_memory_pipeline',
      'tool_error_triage',
      'turn_context_reinject',
    ]);

    // Simulate an older v1.1.0 pack with retired files + a user custom hook, then syncOfficialHookPack upgrades cleanly.
    const packDir = join(fixture.userRoot, 'hooks', 'lilka-hooks');
    await writeFile(join(packDir, '_work-history.ts'), 'export const legacy = true;\n', 'utf8');
    await fixture.loader.savePackHookSource({
      scope: 'user',
      projectId: null,
      packSlug: 'lilka-hooks',
      slug: 'extract_facts',
      source:
        "import { defineHook } from '@dotagents/sdk'; export default defineHook({ name: 'extract_facts', event: 'agent_message_after', async run() {} });\n",
    });
    await fixture.loader.savePackHookSource({
      scope: 'user',
      projectId: null,
      packSlug: 'lilka-hooks',
      slug: 'custom_user_hook',
      source: "import { defineHook } from '@dotagents/sdk'; export default defineHook({ name: 'custom_user_hook', event: 'session_start', async run() {} });\n",
    });
    const downgradedIndex = (await readFile(join(packDir, 'index.ts'), 'utf8')).replace(/version:\s*['"]2\.0\.0['"]/, "version: '1.1.0'");
    await fixture.loader.saveHookPackSource({ scope: 'user', projectId: null, packSlug: 'lilka-hooks', source: downgradedIndex });

    const synced = await fixture.loader.syncOfficialHookPack({ packSlug: 'lilka-hooks', scope: 'user', projectId: null });
    expect(synced.definition.version).toBe('2.0.0');
    expect(existsSync(join(packDir, '_work-history.ts'))).toBe(false);
    expect(existsSync(join(packDir, 'extract_facts.ts'))).toBe(false);
    expect(synced.hooks.some((h) => h.slug === 'custom_user_hook')).toBe(true);
    expect(synced.hooks.some((h) => h.slug === 'stop_memory_pipeline')).toBe(true);

    // Preserves a valid newer semver pack on disk without destructive downgrade.
    const newerIndex = (await readFile(join(packDir, 'index.ts'), 'utf8')).replace(/version:\s*['"]2\.0\.0['"]/, "version: '3.0.0'");
    await fixture.loader.saveHookPackSource({ scope: 'user', projectId: null, packSlug: 'lilka-hooks', source: newerIndex });
    const preservedNewer = await fixture.loader.syncOfficialHookPack({ packSlug: 'lilka-hooks', scope: 'user', projectId: null });
    expect(preservedNewer.definition.version).toBe('3.0.0');

    // Recovers from partial downgrade / corruption even when index.ts already reports 2.0.0 and removes retired leftovers.
    await writeFile(join(packDir, '_work-history.ts'), 'export const zombie = true;\n', 'utf8');
    await writeFile(
      join(packDir, 'update_work_history.ts'),
      "import { defineHook } from '@dotagents/sdk'; export default defineHook({ name: 'update_work_history', event: 'agent_message_after', async run() {} });\n",
      'utf8',
    );
    await writeFile(join(packDir, '_scopes.ts'), 'export const broken = true;\n', 'utf8');
    await writeFile(
      join(packDir, 'index.ts'),
      "import { defineHookPack } from '@dotagents/sdk';\nimport missingHook from './does_not_exist';\nexport default defineHookPack({ name: 'Lilka Hooks', version: '2.0.0', enabled: true, hooks: [missingHook] });\n",
      'utf8',
    );
    const repaired = await fixture.loader.syncOfficialHookPack({ packSlug: 'lilka-hooks', scope: 'user', projectId: null });
    expect(repaired.definition.version).toBe('2.0.0');
    expect(existsSync(join(packDir, '_work-history.ts'))).toBe(false);
    expect(existsSync(join(packDir, 'update_work_history.ts'))).toBe(false);
    expect(repaired.hooks.some((h) => h.slug === 'stop_memory_pipeline')).toBe(true);
    expect(repaired.hooks.some((h) => h.slug === 'turn_context_reinject')).toBe(true);

    const serialized = PortableAgentCodec.serialize({
      metadata: { id: 'agent-1', name: 'lilkagent', description: 'Main', enabled: true },
      systemPrompt: 'You are Lilka.',
      config: {
        backendRequirements: [],
        modelRequirements: [],
        skillRefs: [],
        mcpRefs: [],
        toolRefs: [],
        skillUseMode: 'progressive',
        mcpUseMode: 'progressive',
        toolUseMode: 'progressive',
        toolExecutionMode: 'sync',
        executionSequence: [],
        hookPack: LILKA_HOOKS_PACK_SLUG,
        supportModel: 'openai/gpt-5-mini',
        generation: {},
      },
    });
    const parsed = PortableAgentCodec.parse(serialized);
    expect(parsed.config.hookPack).toBe(LILKA_HOOKS_PACK_SLUG);
    expect(parsed.config.supportModel).toBe('openai/gpt-5-mini');
  });

  it('injects agents.md (Subprojeto > Projeto > Usuário), memories/brief.md, domains/overview.md, work/overview.md and skills catalog on SessionStart, delivers through ScopedLifecycleSink, and resets cache on PreCompact, Compact, and SessionReset', async () => {
    const fixture = await setupLilkaHooksFixture();
    const userAgents = fixture.userRoot;
    const projectAgents = join(fixture.projectWorkspace, '.agents');
    const subAgents = join(fixture.subprojectDir, '.agents');

    await mkdir(join(userAgents, 'memories', 'domains'), { recursive: true });
    await mkdir(join(userAgents, 'memories', 'work'), { recursive: true });
    await mkdir(join(userAgents, 'skills', 'write-clean'), { recursive: true });
    await writeFile(join(userAgents, 'agents.md'), '- Estilo pessoal: respostas concisas em português.\n', 'utf8');
    await writeFile(join(userAgents, 'memories', 'brief.md'), '# Brief Automático (user)\n- Prefere exemplos diretos.\n', 'utf8');
    await writeFile(
      join(userAgents, 'skills', 'write-clean', 'SKILL.md'),
      '---\nname: write-clean\ndescription: "Escrita limpa sem comentários"\nglobs: []\n---\n# Skill\n',
      'utf8',
    );

    await mkdir(join(projectAgents, 'memories', 'domains', 'payments'), { recursive: true });
    await mkdir(join(projectAgents, 'memories', 'work'), { recursive: true });
    await mkdir(join(projectAgents, 'skills', 'deploy-check', 'scripts'), { recursive: true });
    await writeFile(join(projectAgents, 'agents.md'), '- Projeto usa Bun para testes.\n', 'utf8');
    await writeFile(join(projectAgents, 'memories', 'brief.md'), '# Brief Automático (project)\nMonorepo Lilka com pagamentos.\n', 'utf8');
    await writeFile(join(projectAgents, 'memories', 'domains', 'overview.md'), 'Entrypoint principal: API v1 de pagamentos.\n', 'utf8');
    await writeFile(
      join(projectAgents, 'memories', 'work', 'overview.md'),
      '# Memória de Trabalho (project)\n- **2026-12-27 · Migração Gateway** (`2026-12-27-migracao-gateway.md`): Timeout ajustado para 15s.\n',
      'utf8',
    );
    await writeFile(
      join(projectAgents, 'memories', 'domains', 'payments', 'overview.md'),
      '---\nglobs: ["packages/payments/src/**/*.ts"]\n---\n# Domínio Pagamentos (Projeto)\nInvariante do projeto.\n',
      'utf8',
    );
    await writeFile(
      join(projectAgents, 'memories', 'domains', 'payments', 'create-payment.md'),
      [
        '---',
        'globs: ["packages/payments/src/create-payment*.ts"]',
        'triggers: ["POST /v1/payments", "DECLINED_BY_ISSUER"]',
        '---',
        '',
        '# Evento: Criar Pagamento',
        '',
        '## Axiomas',
        '- **[AXI-01] HTTP 200 em recusa:** Gateway X responde HTTP 200 com status de recusa no corpo.',
      ].join('\n'),
      'utf8',
    );
    await writeFile(
      join(projectAgents, 'skills', 'deploy-check', 'SKILL.md'),
      '---\nname: deploy-check\ndescription: "Valida checklist de deploy"\nglobs: ["packages/payments/src/create-payment*.ts"]\ntriggers: ["DECLINED_BY_ISSUER"]\n---\n## Como Avaliar\nChecar logs.\n',
      'utf8',
    );

    await mkdir(join(subAgents, 'memories', 'domains', 'payments'), { recursive: true });
    await writeFile(join(subAgents, 'agents.md'), '- Subprojeto payments exige idempotência estrita.\n', 'utf8');
    await writeFile(join(subAgents, 'memories', 'brief.md'), '# Brief Automático (subproject)\nSubprojeto payments: gateway X.\n', 'utf8');
    await writeFile(
      join(subAgents, 'memories', 'domains', 'payments', 'overview.md'),
      '---\nglobs: ["src/**/*.ts"]\n---\n# Domínio Pagamentos (Subprojeto)\nInvariante prioritária do subprojeto.\n',
      'utf8',
    );

    // Wire ScopedLifecycleSink + ScopedConversationContextPlanExecutor to verify end-to-end SessionStart delivery.
    const sink = new ScopedLifecycleSink(
      fixture.fakeDataSource as never,
      async () => 'user-1',
      async () => ({}),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      fixture.executor,
    );
    const contextExecutor = new ScopedConversationContextPlanExecutor(sink, new HookContentStore());

    await sink.execute(
      {
        boundary: 'run',
        phase: 'before',
        operationId: 'op-ss-1',
        runId: 'run-ss-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentId: 'agent-1',
        agentName: 'lilkagent',
        conversationId: 'conv-precedence',
      },
      { context: { cwd: fixture.subprojectDir } },
    );

    // Layout bootstrapped automatically with .gitignore protecting .env.
    expect(existsSync(join(subAgents, 'facts'))).toBe(true);
    expect(existsSync(join(subAgents, 'memories', 'work'))).toBe(true);
    expect(existsSync(join(subAgents, 'skills'))).toBe(true);
    const subGitignore = await readFile(join(subAgents, '.gitignore'), 'utf8');
    expect(subGitignore).toContain('.env');
    expect(subGitignore).toContain('skills/*/.env');

    const assembled = await contextExecutor.execute({
      conversationId: 'conv-precedence',
      generationRunId: 'run-ss-1',
      projectId: 'proj-1',
      agentId: 'agent-1',
      prompt: 'Preciso revisar o fluxo de pagamento',
      cwd: fixture.subprojectDir,
    });

    const instructionsText = assembled.instructions ?? '';
    const memoryText = assembled.turnContext ?? '';

    expect(instructionsText).toContain('## Scope Precedence (.agents)');
    expect(instructionsText).toContain('Subproject > Project > User');
    expect(instructionsText).toContain('User (~/.agents/agents.md) takes precedence');
    expect(instructionsText).toContain('### Active Skills Catalog');
    expect(instructionsText.indexOf('Subprojeto payments exige idempotência')).toBeLessThan(instructionsText.indexOf('Projeto usa Bun'));
    expect(instructionsText.indexOf('Projeto usa Bun')).toBeLessThan(instructionsText.indexOf('respostas concisas em português'));
    expect(instructionsText).toContain('write-clean');
    expect(instructionsText).toContain('deploy-check');
    // No duplicate injection on turn_context_reinject right after session_start
    expect(instructionsText.match(/## Scope Precedence/g)).toHaveLength(1);

    expect(memoryText).toContain('Subprojeto payments: gateway X');
    expect(memoryText).toContain('Monorepo Lilka com pagamentos');
    expect(memoryText).toContain('Entrypoint principal: API v1 de pagamentos');
    expect(memoryText).toContain('Migração Gateway');

    // Verify all 3 cache-clearing events (PreCompact, Compact, SessionReset) force re-injection.
    for (const resetEvent of [
      { eventName: 'context_compression_before' as const, boundary: 'context' as const, phase: 'before' as const, operationKind: 'compression' },
      { eventName: 'context_compression_after' as const, boundary: 'context' as const, phase: 'after' as const, operationKind: 'compression' },
      { eventName: 'session_reset' as const, boundary: 'context' as const, phase: 'before' as const, operationKind: 'reset' },
    ]) {
      // First read caches the matched domain doc
      await fixture.executor.executeForEvent({
        eventName: 'tool_calling_before',
        event: {
          boundary: 'tool',
          phase: 'before',
          operationId: `op-read-before-${resetEvent.eventName}`,
          planRevision: 1,
          projectId: 'proj-1',
          agentName: 'lilkagent',
          conversationId: 'conv-precedence',
          toolName: 'file_read',
        },
        state: { toolInput: { path: join(fixture.subprojectDir, 'src', 'create-payment.ts') } },
      });

      // Second read hits cache (no injection)
      const cachedRead = await fixture.executor.executeForEvent({
        eventName: 'tool_calling_before',
        event: {
          boundary: 'tool',
          phase: 'before',
          operationId: `op-read-cached-${resetEvent.eventName}`,
          planRevision: 1,
          projectId: 'proj-1',
          agentName: 'lilkagent',
          conversationId: 'conv-precedence',
          toolName: 'file_read',
        },
        state: { toolInput: { path: join(fixture.subprojectDir, 'src', 'create-payment.ts') } },
      });
      expect(cachedRead.state.dotAgentsAppendedContext).toBeUndefined();

      // Emit PreCompact / Compact / SessionReset
      await fixture.executor.executeForEvent({
        eventName: resetEvent.eventName,
        event: {
          boundary: resetEvent.boundary,
          phase: resetEvent.phase,
          operationKind: resetEvent.operationKind,
          operationId: `op-${resetEvent.eventName}`,
          planRevision: 1,
          projectId: 'proj-1',
          agentName: 'lilkagent',
          conversationId: 'conv-precedence',
        },
        state: { context: { tokenCount: 80_000 } },
      });

      // After reset, next tool call re-injects matched domain doc
      const reinjected = await fixture.executor.executeForEvent({
        eventName: 'tool_calling_before',
        event: {
          boundary: 'tool',
          phase: 'before',
          operationId: `op-read-after-${resetEvent.eventName}`,
          planRevision: 1,
          projectId: 'proj-1',
          agentName: 'lilkagent',
          conversationId: 'conv-precedence',
          toolName: 'file_read',
        },
        state: { toolInput: { path: join(fixture.subprojectDir, 'src', 'create-payment.ts') } },
      });
      const reinjectedText = ((reinjected.state.dotAgentsAppendedContext as Array<{ content: string }>) ?? []).map((e) => e.content).join('\n');
      expect(reinjectedText).toContain('AXI-01');
      expect(reinjectedText).not.toContain('globs:');
    }
  });

  it('blocks and injects unread globs/triggers on mutation/execution tools, passes without blocking on read tools, and blocks skill script execution on .env.example vs .env drift', async () => {
    const fixture = await setupLilkaHooksFixture();
    const projectAgents = join(fixture.projectWorkspace, '.agents');

    await mkdir(join(projectAgents, 'memories', 'domains', 'payments'), { recursive: true });
    await writeFile(
      join(projectAgents, 'memories', 'domains', 'payments', 'create-payment.md'),
      [
        '---',
        'globs: ["src/payments/**/*.ts"]',
        'triggers: ["POST /v1/payments"]',
        '---',
        '',
        '# Evento: Criar Pagamento',
        '',
        '## Axiomas',
        '- **[AXI-01] Idempotência obrigatória:** Toda chamada a /v1/payments exige X-Idempotency-Key.',
      ].join('\n'),
      'utf8',
    );

    const skillDir = join(projectAgents, 'skills', 'stripe-sync');
    await mkdir(join(skillDir, 'scripts'), { recursive: true });
    await mkdir(join(skillDir, 'scenarios'), { recursive: true });
    await writeFile(join(skillDir, 'SKILL.md'), '---\nname: stripe-sync\ndescription: "Sincroniza webhooks Stripe"\n---\n# Stripe Sync\n', 'utf8');
    await writeFile(join(skillDir, '.env.example'), 'STRIPE_API_KEY=\nSTRIPE_WEBHOOK_SECRET=\n', 'utf8');
    await writeFile(join(skillDir, 'scripts', 'sync.ts'), 'console.log("ok");\n', 'utf8');

    const sink = new ScopedLifecycleSink(
      fixture.fakeDataSource as never,
      async () => 'user-1',
      async () => ({}),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      fixture.executor,
    );
    const adapter = new ToolSetBuilderAdapter(
      { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} } as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      undefined,
      { get: (token: unknown) => (token === ScopedLifecycleSink ? sink : undefined) } as never,
    );

    let writeExecCount = 0;
    let shellExecCount = 0;
    const wrapped = (
      adapter as unknown as {
        withNativeLifecycle: (
          tools: Record<string, unknown>,
          options: Record<string, unknown>,
        ) => Record<string, { execute: (args: unknown) => Promise<unknown> }>;
      }
    ).withNativeLifecycle(
      {
        file_write: {
          description: 'Write file',
          execute: async () => {
            writeExecCount += 1;
            return { ok: true };
          },
        },
        file_read: {
          description: 'Read file',
          execute: async () => ({ content: 'export const pay = true;' }),
        },
        run_shell: {
          description: 'Run shell',
          execute: async () => {
            shellExecCount += 1;
            return { stdout: 'synced' };
          },
        },
      },
      { agentId: 'agent-1', agentName: 'lilkagent', projectId: 'proj-1', conversationId: 'conv-pretool', generationRunId: 'run-pretool' },
    );

    // 1. Mutation on unread glob -> BLOCKED with injectedMemoryContext attached; tool not executed
    const firstWrite = (await wrapped.file_write.execute({ path: join(fixture.projectWorkspace, 'src', 'payments', 'handler.ts') })) as Record<string, unknown>;
    expect(firstWrite.code).toBe('HOOK_BLOCKED');
    expect(String(firstWrite.injectedMemoryContext ?? '')).toContain('AXI-01');
    expect(String(firstWrite.injectedMemoryContext ?? '')).not.toContain('globs:');
    expect(writeExecCount).toBe(0);

    // 2. Immediate retry after reading injected context -> ALLOWED because cache was marked
    const retryWrite = (await wrapped.file_write.execute({ path: join(fixture.projectWorkspace, 'src', 'payments', 'handler.ts') })) as Record<string, unknown>;
    expect(retryWrite.ok).toBe(true);
    expect(writeExecCount).toBe(1);

    // 3. Read-only tool on fresh session -> INJECTS WITHOUT BLOCKING
    const readWrapped = (
      adapter as unknown as {
        withNativeLifecycle: (
          tools: Record<string, unknown>,
          options: Record<string, unknown>,
        ) => Record<string, { execute: (args: unknown) => Promise<unknown> }>;
      }
    ).withNativeLifecycle(
      {
        file_read: {
          description: 'Read file',
          execute: async () => ({ content: 'export const pay = true;' }),
        },
      },
      { agentId: 'agent-1', agentName: 'lilkagent', projectId: 'proj-1', conversationId: 'conv-readonly', generationRunId: 'run-readonly' },
    );
    const readResult = (await readWrapped.file_read.execute({ path: join(fixture.projectWorkspace, 'src', 'payments', 'handler.ts') })) as Record<
      string,
      unknown
    >;
    expect(readResult.code).toBeUndefined();
    expect(readResult.content).toBe('export const pay = true;');
    expect(String(readResult.injectedMemoryContext ?? '')).toContain('AXI-01');

    // 4. Skill script invocation with missing .env -> BLOCKED listing missing keys
    const driftBlocked = (await wrapped.run_shell.execute({
      command: 'bun run .agents/skills/stripe-sync/scripts/sync.ts',
    })) as Record<string, unknown>;
    expect(driftBlocked.code).toBe('HOOK_BLOCKED');
    expect(String(driftBlocked.error ?? '')).toContain('STRIPE_API_KEY');
    expect(String(driftBlocked.error ?? '')).toContain('STRIPE_WEBHOOK_SECRET');
    expect(shellExecCount).toBe(0);

    // Partial .env -> STILL BLOCKED listing only the missing key (and never leaking values)
    await writeFile(join(skillDir, '.env'), 'STRIPE_API_KEY=sk_live_secret_value_do_not_leak\n', 'utf8');
    const partialDrift = (await wrapped.run_shell.execute({
      command: 'bun run .agents/skills/stripe-sync/scripts/sync.ts',
    })) as Record<string, unknown>;
    expect(partialDrift.code).toBe('HOOK_BLOCKED');
    expect(String(partialDrift.error ?? '')).toContain('STRIPE_WEBHOOK_SECRET');
    expect(String(partialDrift.error ?? '')).not.toContain('sk_live_secret_value_do_not_leak');
    expect(shellExecCount).toBe(0);

    // Complete .env -> ALLOWED (and .gitignore auto-enforced)
    await writeFile(join(skillDir, '.env'), 'STRIPE_API_KEY=sk_live_ok\nSTRIPE_WEBHOOK_SECRET=whsec_ok\n', 'utf8');
    const allowedSkillScript = (await wrapped.run_shell.execute({
      command: 'bun run .agents/skills/stripe-sync/scripts/sync.ts',
    })) as Record<string, unknown>;
    expect(allowedSkillScript.stdout).toBe('synced');
    expect(shellExecCount).toBe(1);
    const projectGitignore = await readFile(join(projectAgents, '.gitignore'), 'utf8');
    expect(projectGitignore).toContain('skills/*/.env');
  });

  it('runs non-blocking Stop Extractor (atomic facts/*.md + dedup + secret filter), updates memories/work/overview.md + session note, triggers hybrid Consolidator into memories/brief.md (keeping agents.md untouched), scaffolds skills, and safely prunes consolidated facts', async () => {
    const fixture = await setupLilkaHooksFixture({
      userName: 'Caleul Almeida',
      supportModelResponder: (prompt, system) => {
        if (system?.includes('Memory Extractor')) {
          return [
            'user | Usuário prefere respostas diretas em português sem pedir permissão para ações seguras.',
            'project | Timeout do Gateway X aumentado de 5s para 15s porque picos de latência no almoço geravam falso negativo.',
            'project | Descoberto que o Gateway X responde HTTP 200 com status de recusa no corpo quando o cartão é negado.',
            'project | Procedimento da skill stripe-reconcile exige STRIPE_API_KEY para validar webhooks.',
            'project | Sempre executar bun run typecheck antes de publicar PR.',
            'project | Token vazado sk-abcdefghijklmnopqrstuvwxyz123456 não deve ser salvo.',
          ].join('\n');
        }
        if (system?.includes('consolidate session working memory')) {
          return JSON.stringify({
            title: 'Ajuste Gateway X e Webhooks',
            summary: 'Timeout do Gateway X ajustado para 15s e recusa HTTP 200 documentada.',
            objective: 'Estabilizar integração do Gateway X de pagamentos.',
            decisions: ['Aumentar timeout para 15s', 'Tratar recusa no corpo HTTP 200'],
            outcomes: ['Regras extraídas para memória de domínio'],
            nextSteps: ['Monitorar picos de latência'],
          });
        }
        if (prompt.includes('sem pedir permissão')) {
          return JSON.stringify({
            classification: 'BRIEF',
            content: 'Responder de forma direta em português sem pedir permissão para ações seguras.',
            replaces: 'Sempre pedir permissão antes de qualquer ação',
          });
        }
        if (prompt.includes('Timeout do Gateway X')) {
          return JSON.stringify({
            classification: 'DOMAIN',
            entity: 'payments',
            event: 'create-payment',
            axiomTitle: 'Timeout do Gateway X',
            content: 'Timeout do Gateway X aumentado de 5s para 15s por picos de latência no almoço.',
            globs: ['src/modules/payments/create-payment*.ts'],
            triggers: ['POST /v1/payments'],
            structuralImpact: true,
          });
        }
        if (prompt.includes('HTTP 200')) {
          return JSON.stringify({
            classification: 'DOMAIN',
            entity: 'payments',
            event: 'create-payment',
            axiomTitle: 'HTTP 200 em recusa',
            content: 'Gateway X responde HTTP 200 com status de recusa no corpo quando o cartão é negado.',
            triggers: ['DECLINED_BY_ISSUER'],
            structuralImpact: false,
          });
        }
        if (prompt.includes('stripe-reconcile')) {
          return JSON.stringify({
            classification: 'SKILL',
            skillName: 'stripe-reconcile',
            envVars: ['STRIPE_API_KEY'],
            content: 'Executar script de reconciliação Stripe validando assinatura do webhook.',
          });
        }
        return JSON.stringify({ classification: 'DESCARTAR' });
      },
    });

    const projectAgents = join(fixture.projectWorkspace, '.agents');
    await mkdir(join(projectAgents, 'skills', 'pr-validation'), { recursive: true });
    await writeFile(
      join(projectAgents, 'skills', 'pr-validation', 'SKILL.md'),
      '---\nname: pr-validation\ndescription: "Validação de PR"\n---\n## Validações\n- Sempre executar bun run typecheck antes de publicar PR.\n',
      'utf8',
    );
    const originalUserAgentsMd = '# Regras Manuais do Usuário\n- Este arquivo é 100% controlado pelo usuário.\n';
    await writeFile(join(fixture.userRoot, 'agents.md'), originalUserAgentsMd, 'utf8');
    await mkdir(join(fixture.userRoot, 'memories'), { recursive: true });
    await writeFile(
      join(fixture.userRoot, 'memories', 'brief.md'),
      '# Brief Automático (user)\n\n## Diretrizes Aprendidas\n- Sempre pedir permissão antes de qualquer ação.\n',
      'utf8',
    );

    // Seed an old fully-consolidated fact file (older than retention_days: 7) AND an old file with an unconsolidated fact.
    await mkdir(join(projectAgents, 'facts'), { recursive: true });
    await writeFile(
      join(projectAgents, 'facts', '2026-12-01-caleul.md'),
      '# Facts 2026-12-01\n\n- [09:00:00] Timeout antigo já obsoleto porque foi trocado.\n',
      'utf8',
    );
    await writeFile(
      join(projectAgents, 'facts', '2026-12-02-caleul.md'),
      '# Facts 2026-12-02\n\n<!-- consolidated-until: 09:00:00 -->\n- [09:10:00] Regra antiga pendente ainda não consolidada.\n',
      'utf8',
    );

    // Configure hybrid threshold = 3 so Stop triggers consolidation automatically on the project scope.
    await mkdir(join(projectAgents, 'memories'), { recursive: true });
    await writeFile(
      join(projectAgents, 'memories', 'config.yaml'),
      'consolidation:\n  trigger: hybrid\n  pending_facts_threshold: 3\n  idle_timeout_minutes: 10\nretention:\n  auto_prune_consolidated: true\n  retention_days: 7\n',
      'utf8',
    );

    // Execute Stop (agent_message_after, async: true)
    await fixture.executor.executeForEvent({
      eventName: 'agent_message_after',
      event: {
        boundary: 'turn',
        phase: 'after',
        operationId: 'op-stop-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-stop-pipeline',
      },
      state: {
        userPrompt: 'Ajustando integração do Gateway X de pagamentos e skill stripe-reconcile.',
        assistantText: 'Timeout do Gateway X aumentado para 15s e comportamento HTTP 200 documentado.',
      },
    });
    await fixture.executor.waitForPendingAsyncHooks();

    // 1. User facts saved in ~/.agents/facts/YYYY-MM-DD.md (below threshold of 15 -> not yet consolidated until session_end)
    const userFactFiles = await readdir(join(fixture.userRoot, 'facts'));
    expect(userFactFiles).toHaveLength(1);
    expect(userFactFiles[0]).toMatch(/^\d{4}-\d{2}-\d{2}\.md$/);
    const userFactsRaw = await readFile(join(fixture.userRoot, 'facts', userFactFiles[0]!), 'utf8');
    expect(userFactsRaw).toContain('sem pedir permissão');
    expect(userFactsRaw).not.toContain('Gateway X');
    expect(userFactsRaw).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456');

    // 2. Project work memory consolidated into memories/work/overview.md + memories/work/{sessao}.md
    const workOverview = await readFile(join(projectAgents, 'memories', 'work', 'overview.md'), 'utf8');
    expect(workOverview).toContain('Ajuste Gateway X e Webhooks');
    const workFiles = (await readdir(join(projectAgents, 'memories', 'work'))).filter((name) => name !== 'overview.md');
    expect(workFiles.length).toBeGreaterThanOrEqual(1);
    const workNote = await readFile(join(projectAgents, 'memories', 'work', workFiles[0]!), 'utf8');
    expect(workNote).toContain('Estabilizar integração do Gateway X');

    // 3. Project consolidation was triggered automatically on Stop (>= 3 pending facts)!
    const eventMd = await readFile(join(projectAgents, 'memories', 'domains', 'payments', 'create-payment.md'), 'utf8');
    expect(eventMd).toContain('[AXI-01]');
    expect(eventMd).toContain('[AXI-02]');
    expect(eventMd).toContain('HTTP 200 em recusa');

    const entityOverview = await readFile(join(projectAgents, 'memories', 'domains', 'payments', 'overview.md'), 'utf8');
    expect(entityOverview).toContain('`create-payment.md`');
    const rootDomainsOverview = await readFile(join(projectAgents, 'memories', 'domains', 'overview.md'), 'utf8');
    expect(rootDomainsOverview).toContain('payments');

    // 4. Skill scaffolded automatically with SKILL.md, scenarios/, scripts/, .env.example, and .gitignore!
    const createdSkillDir = join(projectAgents, 'skills', 'stripe-reconcile');
    expect(existsSync(join(createdSkillDir, 'SKILL.md'))).toBe(true);
    expect(existsSync(join(createdSkillDir, 'scenarios'))).toBe(true);
    expect(existsSync(join(createdSkillDir, 'scripts'))).toBe(true);
    const skillEnvExample = await readFile(join(createdSkillDir, '.env.example'), 'utf8');
    expect(skillEnvExample).toContain('STRIPE_API_KEY=');
    const projectGitignore = await readFile(join(projectAgents, '.gitignore'), 'utf8');
    expect(projectGitignore).toContain('skills/*/.env');

    // 5. Safe retention: old 100%-consolidated fact files (>7 days) deleted; today's file has checkpoint + pruned consolidated lines.
    expect(existsSync(join(projectAgents, 'facts', '2026-12-01-caleul.md'))).toBe(false);
    expect(existsSync(join(projectAgents, 'facts', '2026-12-02-caleul.md'))).toBe(false);
    const remainingProjectFactFiles = await readdir(join(projectAgents, 'facts'));
    expect(remainingProjectFactFiles).toHaveLength(1);
    const todayProjectFacts = await readFile(join(projectAgents, 'facts', remainingProjectFactFiles[0]!), 'utf8');
    expect(todayProjectFacts).toMatch(/<!-- consolidated-until: \d{2}:\d{2}:\d{2} -->/);
    expect(todayProjectFacts).not.toContain('Timeout do Gateway X');
    expect(todayProjectFacts).not.toContain('bun run typecheck');
    expect(todayProjectFacts).not.toContain('sk-abcdefghijklmnopqrstuvwxyz123456');

    // 6. Verify direct textual search via _search.ts (rg/grep over .agents/, excluding .env)
    await writeFile(join(createdSkillDir, '.env'), 'STRIPE_API_KEY=super_secret_should_never_match\n', 'utf8');
    const searchMod = await importDotAgentsModule<{
      searchDotAgentsText: (scopes: unknown[], query: string) => Promise<Array<{ filePath: string; line: string }>>;
    }>(join(fixture.userRoot, 'hooks', 'lilka-hooks', '_search.ts'));
    const scopesMod = await importDotAgentsModule<{
      buildScope: (scope: string, agentsRoot: string, baseRoot: string, label: string) => unknown;
    }>(join(fixture.userRoot, 'hooks', 'lilka-hooks', '_scopes.ts'));
    const projectScopeObj = scopesMod.buildScope('project', projectAgents, fixture.projectWorkspace, 'project');
    const axiomHits = await searchMod.searchDotAgentsText([projectScopeObj], 'AXI-01');
    expect(axiomHits.length).toBeGreaterThanOrEqual(1);
    expect(axiomHits.some((hit) => hit.filePath.endsWith('create-payment.md'))).toBe(true);
    const secretHits = await searchMod.searchDotAgentsText([projectScopeObj], 'super_secret_should_never_match');
    expect(secretHits).toHaveLength(0);

    // 7. Flush user scope on session_end -> updates ~/.agents/memories/brief.md and NEVER touches ~/.agents/agents.md!
    await fixture.executor.executeForEvent({
      eventName: 'session_end',
      event: {
        boundary: 'run',
        phase: 'after',
        operationId: 'op-session-end-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-stop-pipeline',
      },
      state: {},
    });
    await fixture.executor.waitForPendingAsyncHooks();

    // User agents.md MUST remain byte-for-byte untouched!
    expect(await readFile(join(fixture.userRoot, 'agents.md'), 'utf8')).toBe(originalUserAgentsMd);
    // Learned behavioral directive went to memories/brief.md and replaced obsolete directive!
    const userBrief = await readFile(join(fixture.userRoot, 'memories', 'brief.md'), 'utf8');
    expect(userBrief).toContain('Responder de forma direta em português sem pedir permissão');
    expect(userBrief).not.toContain('Sempre pedir permissão antes de qualquer ação');
  });

  it('short-circuits immediately when LILKA_INTERNAL=1 and imports external memories into memories/brief.md and memories/work/ without mutating agents.md', async () => {
    const fixture = await setupLilkaHooksFixture();
    await writeFile(join(fixture.projectWorkspace, '.agents', 'agents.md'), '- Regra visível.\n', 'utf8');

    process.env.LILKA_INTERNAL = '1';
    const suppressed = await fixture.executor.executeForEvent({
      eventName: 'session_start',
      event: {
        boundary: 'run',
        phase: 'before',
        operationId: 'op-internal-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-internal',
      },
      state: {},
    });
    expect(suppressed.traces).toHaveLength(0);
    expect(suppressed.state.dotAgentsAppendedContext).toBeUndefined();
    delete process.env.LILKA_INTERNAL;

    const workspace = await createTempDir('lilka-import-memory-');
    await mkdir(join(workspace, '.cursor', 'rules'), { recursive: true });
    await mkdir(join(workspace, '.claude', 'memory'), { recursive: true });
    await writeFile(join(workspace, 'CLAUDE.md'), '# Claude Rules\n- Sempre validar contratos tRPC antes de commitar.\n', 'utf8');
    await writeFile(join(workspace, '.claude', 'memory', 'payments-notes.md'), 'Notas antigas do Claude sobre o gateway.\n', 'utf8');

    const first = await importExternalMemories({
      workspaceRoot: workspace,
      targetAgentsRoot: join(workspace, '.agents'),
    });
    expect(first.updatedAgentsMd).toBe(false);
    expect(first.updatedBriefMd).toBe(true);
    expect(existsSync(join(workspace, '.agents', 'agents.md'))).toBe(false);
    const briefMd = await readFile(join(workspace, '.agents', 'memories', 'brief.md'), 'utf8');
    expect(briefMd).toContain('Sempre validar contratos tRPC');
    const workOverview = await readFile(join(workspace, '.agents', 'memories', 'work', 'overview.md'), 'utf8');
    expect(workOverview).toContain('payments-notes');

    let cliOut = '';
    const cliCode = await runCli(['import-memory', '--root', workspace, '--output', 'json'], {
      stdoutWrite: (chunk) => {
        cliOut += chunk;
      },
      stderrWrite: () => {},
      isTTY: false,
    });
    expect(cliCode).toBe(0);
    expect(JSON.parse(cliOut).targetAgentsRoot).toBe(join(workspace, '.agents'));

    const scriptCode = await runImportMemoryScript(['--root', workspace, '--output', 'json']);
    expect(scriptCode).toBe(0);
  });
});
