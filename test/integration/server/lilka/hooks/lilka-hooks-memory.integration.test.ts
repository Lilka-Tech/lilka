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
import { DotAgentsSdkSyncService, migrateDotAgentsPluralDirs } from '@/server/shared/dotagents';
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

describe('lilka-hooks native DotAgents memory lifecycle', () => {
  it('registers lilka-hooks natively without pack.json, binds to lilkagent, preserves hook_pack in PortableAgentCodec, and protects .agents/memory from plural migration', async () => {
    const fixture = await setupLilkaHooksFixture();

    expect(existsSync(join(fixture.userRoot, 'hooks', 'lilka-hooks', 'index.ts'))).toBe(true);
    expect(existsSync(join(fixture.userRoot, 'hooks', 'lilka-hooks', 'pack.json'))).toBe(false);

    const packs = await fixture.loader.listPacks('proj-1');
    const lilkaPack = packs.packs.find((pack) => pack.slug === LILKA_HOOKS_PACK_SLUG);
    expect(lilkaPack).toBeDefined();
    expect(lilkaPack?.hooks.map((hook) => hook.slug).sort()).toEqual([
      'capture_eval_signal',
      'compact_reset_cache',
      'consolidate_evals',
      'consolidate_memory',
      'context_history_pruner',
      'extract_facts',
      'extract_tool_facts',
      'guard_destructive_shell',
      'pre_tool_memory_guard',
      'session_context_injection',
      'tool_error_triage',
      'update_work_history',
    ]);

    const bindings = await fixture.loader.readAgentBindings({ projectId: 'proj-1', agentName: 'lilkagent' });
    expect(bindings?.hookPack).toBe(LILKA_HOOKS_PACK_SLUG);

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

    const projectAgentsRoot = join(fixture.projectWorkspace, '.agents');
    await mkdir(join(projectAgentsRoot, 'memory', 'facts'), { recursive: true });
    await writeFile(join(projectAgentsRoot, 'memory', 'BRIEF.md'), '# BRIEF\n', 'utf8');
    await writeFile(join(projectAgentsRoot, 'memory', 'facts', '2026-12-23-caleul.txt'), '[08:00] Fato preservado.\n', 'utf8');
    const migration = await migrateDotAgentsPluralDirs(projectAgentsRoot);
    expect(migration.migrated).toEqual([]);
    expect(existsSync(join(projectAgentsRoot, 'memory', 'BRIEF.md'))).toBe(true);
    expect(existsSync(join(projectAgentsRoot, 'memories'))).toBe(false);
  });

  it('enforces Subprojeto > Projeto > Usuário precedence, injects frontmatter globs/triggers/skills catalog, resets cache on Compact, and enforces work/{slug}/ when enabled', async () => {
    const fixture = await setupLilkaHooksFixture();
    const userAgents = fixture.userRoot;
    const projectAgents = join(fixture.projectWorkspace, '.agents');
    const subAgents = join(fixture.subprojectDir, '.agents');

    await mkdir(join(userAgents, 'memory', 'domains'), { recursive: true });
    await mkdir(join(userAgents, 'skills', 'write-clean'), { recursive: true });
    await writeFile(join(userAgents, 'agents.md'), '- Estilo pessoal: respostas concisas em português.\n', 'utf8');
    await writeFile(join(userAgents, 'memory', 'BRIEF.md'), 'Perfil do usuário Caleul.\n', 'utf8');
    await writeFile(
      join(userAgents, 'skills', 'write-clean', 'SKILL.md'),
      '---\ndescription: "Escrita limpa sem comentários"\nglobs: []\n---\n# Skill\n',
      'utf8',
    );

    await mkdir(join(projectAgents, 'memory', 'domains', 'payments'), { recursive: true });
    await mkdir(join(projectAgents, 'skills', 'deploy-check'), { recursive: true });
    await writeFile(join(projectAgents, 'agents.md'), '- Projeto usa Bun para testes.\n', 'utf8');
    await writeFile(join(projectAgents, 'memory', 'BRIEF.md'), 'Monorepo Lilka com módulo de pagamentos.\n', 'utf8');
    await writeFile(join(projectAgents, 'memory', 'domains', 'overview.md'), 'Entrypoint principal: API v1.\n', 'utf8');
    await writeFile(
      join(projectAgents, 'memory', 'domains', 'payments', 'overview.md'),
      '---\nglobs: ["packages/payments/src/**/*.ts"]\n---\n# Domínio Pagamentos (Projeto)\nInvariante do projeto.\n',
      'utf8',
    );
    await writeFile(
      join(projectAgents, 'memory', 'domains', 'payments', 'create-payment.md'),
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
      '---\ndescription: "Valida checklist de deploy"\nglobs: ["packages/payments/src/create-payment*.ts"]\ntriggers: ["DECLINED_BY_ISSUER"]\n---\n## Como Avaliar\nChecar logs.\n',
      'utf8',
    );

    await mkdir(join(subAgents, 'memory', 'domains', 'payments'), { recursive: true });
    await writeFile(join(subAgents, 'agents.md'), '- Subprojeto payments exige idempotência estrita.\n', 'utf8');
    await writeFile(join(subAgents, 'memory', 'BRIEF.md'), 'Subprojeto payments: gateway X.\n', 'utf8');
    await writeFile(
      join(subAgents, 'memory', 'domains', 'payments', 'overview.md'),
      '---\nglobs: ["src/**/*.ts"]\n---\n# Domínio Pagamentos (Subprojeto)\nInvariante prioritária do subprojeto.\n',
      'utf8',
    );

    const sessionResult = await fixture.executor.executeForEvent({
      eventName: 'user_message_before',
      event: {
        boundary: 'context',
        phase: 'before',
        operationId: 'op-session-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-precedence',
      },
      state: {
        context: {
          query: 'Preciso revisar o fluxo de pagamento',
          cwd: fixture.subprojectDir,
          sections: { instructions: [], memory: [], knowledge: [], files: [] },
        },
      },
    });

    const appended = (sessionResult.state.dotAgentsAppendedContext as Array<{ section: string; content: string }>) ?? [];
    const instructionsText = appended
      .filter((entry) => entry.section === 'instructions')
      .map((entry) => entry.content)
      .join('\n');
    const memoryText = appended
      .filter((entry) => entry.section === 'memory')
      .map((entry) => entry.content)
      .join('\n');

    expect(instructionsText).toContain('## Scope Precedence (.agents)');
    expect(instructionsText).toContain('Subproject > Project > User');
    expect(instructionsText).toContain('User (~/.agents/agents.md) takes precedence');
    expect(instructionsText).toContain('### Active Skills Catalog');
    expect(instructionsText.indexOf('Subprojeto payments exige idempotência')).toBeLessThan(instructionsText.indexOf('Projeto usa Bun'));
    expect(instructionsText.indexOf('Projeto usa Bun')).toBeLessThan(instructionsText.indexOf('respostas concisas em português'));
    expect(instructionsText).toContain('write-clean');
    expect(instructionsText).toContain('deploy-check');
    expect(memoryText).toContain('Subprojeto payments: gateway X');
    expect(memoryText).toContain('Monorepo Lilka com módulo de pagamentos');
    expect(memoryText).toContain('Entrypoint principal: API v1');

    const firstToolCall = await fixture.executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-tool-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-precedence',
        toolName: 'file_read',
      },
      state: {
        toolInput: { path: join(fixture.subprojectDir, 'src', 'create-payment.ts') },
      },
    });
    const firstInjected = ((firstToolCall.state.dotAgentsAppendedContext as Array<{ content: string }>) ?? []).map((e) => e.content).join('\n');
    expect(firstInjected).toContain('Invariante prioritária do subprojeto');
    expect(firstInjected).toContain('AXI-01');
    expect(firstInjected).toContain('Checar logs.');
    expect(firstInjected).not.toContain('globs:');
    expect(firstInjected.indexOf('Invariante prioritária do subprojeto')).toBeLessThan(firstInjected.indexOf('Invariante do projeto'));

    const secondToolCall = await fixture.executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-tool-2',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-precedence',
        toolName: 'file_read',
      },
      state: {
        toolInput: { path: join(fixture.subprojectDir, 'src', 'create-payment.ts') },
      },
    });
    expect(secondToolCall.state.dotAgentsAppendedContext).toBeUndefined();

    await fixture.executor.executeForEvent({
      eventName: 'context_compression_after',
      event: {
        boundary: 'context',
        phase: 'after',
        operationKind: 'compression',
        operationId: 'op-compact-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-precedence',
      },
      state: { context: { tokenCount: 80_000 } },
    });

    const afterCompactToolCall = await fixture.executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-tool-3',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-precedence',
        toolName: 'file_read',
      },
      state: {
        toolInput: { path: join(fixture.subprojectDir, 'src', 'create-payment.ts') },
      },
    });
    const afterCompactInjected = ((afterCompactToolCall.state.dotAgentsAppendedContext as Array<{ content: string }>) ?? []).map((e) => e.content).join('\n');
    expect(afterCompactInjected).toContain('AXI-01');

    await writeFile(join(projectAgents, 'memory', 'config.yaml'), 'work:\n  enforce_artifacts: true\n', 'utf8');

    const blockedEdit = await fixture.executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-edit-blocked',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-precedence',
        toolName: 'file_write',
      },
      state: {
        toolInput: { path: join(fixture.projectWorkspace, 'src', 'index.ts') },
      },
    });
    expect(blockedEdit.blocked?.reason).toContain('investigation.md');

    const demandDir = join(projectAgents, 'memory', 'work', 'fix-gateway-timeout');
    await mkdir(demandDir, { recursive: true });
    await writeFile(join(demandDir, 'investigation.md'), '# Investigation\nLatency spikes at noon.\n', 'utf8');
    await writeFile(join(demandDir, 'direction.md'), '# Direction\nRaise timeout to 15s.\n', 'utf8');
    await writeFile(join(demandDir, 'tasks.md'), '- [ ] Update timeout\n', 'utf8');

    const allowedEdit = await fixture.executor.executeForEvent({
      eventName: 'tool_calling_before',
      event: {
        boundary: 'tool',
        phase: 'before',
        operationId: 'op-edit-allowed',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-precedence',
        toolName: 'file_write',
      },
      state: {
        toolInput: { path: join(fixture.projectWorkspace, 'src', 'index.ts') },
      },
    });
    expect(allowedEdit.blocked).toBeUndefined();
  });

  it('extracts sparse facts/*.txt with exclusive routing, deduplicates against memory and skills, truncates work/history.md by ceiling X, and consolidates with checkpoint and BRIEF.md', async () => {
    const fixture = await setupLilkaHooksFixture({
      userName: 'Caleul Almeida',
      supportModelResponder: (prompt, system) => {
        if (system?.includes('Extract only genuinely new durable facts')) {
          return [
            'user | Usuário definiu que não precisa pedir permissão para ações não críticas dentro do escopo.',
            'project | Timeout do Gateway X aumentado de 5s para 15s porque picos de latência no almoço geravam falso negativo.',
            'project | Descoberto que o Gateway X responde HTTP 200 com status de recusa no corpo quando o cartão é negado.',
            'project | Sempre executar bun run typecheck antes de publicar PR.',
          ].join('\n');
        }
        if (prompt.includes('não precisa pedir permissão')) {
          return JSON.stringify({
            classification: 'BEHAVIOR',
            content: 'Não pedir permissão para ações não críticas dentro do escopo solicitado.',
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
            globs: ['src/modules/payments/use-cases/create-payment*.ts'],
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
        return JSON.stringify({ classification: 'DESCARTAR' });
      },
    });

    const projectAgents = join(fixture.projectWorkspace, '.agents');
    await mkdir(join(projectAgents, 'skills', 'pr-validation'), { recursive: true });
    await writeFile(
      join(projectAgents, 'skills', 'pr-validation', 'SKILL.md'),
      '---\ndescription: "Validação de PR"\n---\n## Validações\n- Sempre executar bun run typecheck antes de publicar PR.\n',
      'utf8',
    );
    await writeFile(
      join(fixture.userRoot, 'agents.md'),
      '# Regras do Usuário\n\n## Regras Aprendidas\n- Sempre pedir permissão antes de qualquer ação.\n',
      'utf8',
    );
    await mkdir(join(projectAgents, 'memory'), { recursive: true });
    await writeFile(join(projectAgents, 'memory', 'config.yaml'), 'work:\n  history_max_bytes: 280\n', 'utf8');

    for (let turn = 1; turn <= 3; turn += 1) {
      await fixture.executor.executeForEvent({
        eventName: 'agent_message_after',
        event: {
          boundary: 'turn',
          phase: 'after',
          operationId: `op-turn-${turn}`,
          planRevision: 1,
          projectId: 'proj-1',
          agentName: 'lilkagent',
          conversationId: 'conv-facts',
        },
        state: {
          userPrompt: `Turno ${turn}: Ajustando integração do Gateway X de pagamentos com novas regras.`,
          assistantText: `Turno ${turn}: Timeout do Gateway X aumentado de 5s para 15s e comportamento HTTP 200 documentado.`,
        },
      });
      await fixture.executor.waitForPendingAsyncHooks();
    }

    const userFactFiles = await readdir(join(fixture.userRoot, 'memories', 'facts'));
    expect(userFactFiles).toHaveLength(1);
    expect(userFactFiles[0]).toMatch(/^\d{4}-\d{2}-\d{2}\.txt$/);
    const userFactsRaw = await readFile(join(fixture.userRoot, 'memories', 'facts', userFactFiles[0]!), 'utf8');
    expect(userFactsRaw).toContain('não precisa pedir permissão');
    expect(userFactsRaw).not.toContain('Gateway X');
    expect(userFactsRaw).not.toContain('---');

    const projectFactFiles = await readdir(join(projectAgents, 'memory', 'facts'));
    expect(projectFactFiles).toHaveLength(1);
    expect(projectFactFiles[0]).toMatch(/^\d{4}-\d{2}-\d{2}-caleul\.txt$/);
    const projectFactsRaw = await readFile(join(projectAgents, 'memory', 'facts', projectFactFiles[0]!), 'utf8');
    expect(projectFactsRaw).toContain('Timeout do Gateway X aumentado de 5s para 15s');
    expect(projectFactsRaw).toContain('HTTP 200 com status de recusa');
    expect(projectFactsRaw).not.toContain('bun run typecheck');
    expect(projectFactsRaw).not.toContain('não precisa pedir permissão');
    expect(projectFactsRaw.trim().split('\n')).toHaveLength(2);

    const projectHistory = await readFile(join(projectAgents, 'memory', 'work', 'history.md'), 'utf8');
    const userHistory = await readFile(join(fixture.userRoot, 'memories', 'work', 'history.md'), 'utf8');
    expect(Buffer.byteLength(projectHistory, 'utf8')).toBeLessThanOrEqual(280);
    expect(Buffer.byteLength(userHistory, 'utf8')).toBeLessThanOrEqual(280);
    expect(projectHistory).toContain('Turno 3');
    expect(projectHistory).not.toContain('Turno 1');
    expect(userHistory).toContain('Turno 3');

    await fixture.executor.executeForEvent({
      eventName: 'session_end',
      event: {
        boundary: 'run',
        phase: 'after',
        operationId: 'op-session-end-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-facts',
      },
      state: {},
    });
    await fixture.executor.waitForPendingAsyncHooks();

    const updatedUserAgents = await readFile(join(fixture.userRoot, 'agents.md'), 'utf8');
    expect(updatedUserAgents).toContain('Não pedir permissão para ações não críticas');
    expect(updatedUserAgents).not.toContain('Sempre pedir permissão antes de qualquer ação');

    const eventMd = await readFile(join(projectAgents, 'memory', 'domains', 'payments', 'create-payment.md'), 'utf8');
    expect(eventMd).toContain('# Evento: create-payment');
    expect(eventMd).toContain('[AXI-01]');
    expect(eventMd).toContain('[AXI-02]');
    expect(eventMd).toContain('HTTP 200 em recusa');

    const overviewMd = await readFile(join(projectAgents, 'memory', 'domains', 'payments', 'overview.md'), 'utf8');
    expect(overviewMd).toContain('`create-payment.md`');

    const briefMd = await readFile(join(projectAgents, 'memory', 'BRIEF.md'), 'utf8');
    expect(briefMd).toContain('# BRIEF');
    expect(briefMd).toContain('payments');

    const checkpointedProjectFacts = await readFile(join(projectAgents, 'memory', 'facts', projectFactFiles[0]!), 'utf8');
    expect(checkpointedProjectFacts).toMatch(/# consolidated-until: \d{2}:\d{2}/);

    expect(existsSync(join(projectAgents, 'memory', 'chronicles'))).toBe(false);
    expect(existsSync(join(projectAgents, 'memory', 'domains', 'payments', 'entity.md'))).toBe(false);
    expect(existsSync(join(projectAgents, 'memory', 'domains', 'payments', 'events.jsonl'))).toBe(false);

    const beforeSecondConsolidation = eventMd;
    await fixture.executor.executeForEvent({
      eventName: 'session_end',
      event: {
        boundary: 'run',
        phase: 'after',
        operationId: 'op-session-end-2',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-facts',
      },
      state: {},
    });
    await fixture.executor.waitForPendingAsyncHooks();
    const afterSecondConsolidation = await readFile(join(projectAgents, 'memory', 'domains', 'payments', 'create-payment.md'), 'utf8');
    expect(afterSecondConsolidation).toBe(beforeSecondConsolidation);
  });

  it('short-circuits immediately when LILKA_INTERNAL=1 and suppresses legacy memory runtime in ScopedLifecycleSink when lilka-hooks is active', async () => {
    const fixture = await setupLilkaHooksFixture();
    await writeFile(join(fixture.projectWorkspace, '.agents', 'agents.md'), '- Regra visível.\n', 'utf8');

    process.env.LILKA_INTERNAL = '1';
    const suppressed = await fixture.executor.executeForEvent({
      eventName: 'user_message_before',
      event: {
        boundary: 'context',
        phase: 'before',
        operationId: 'op-internal-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-internal',
      },
      state: { context: { query: 'test' } },
    });
    expect(suppressed.traces).toHaveLength(0);
    expect(suppressed.state.dotAgentsAppendedContext).toBeUndefined();

    delete process.env.LILKA_INTERNAL;
    let legacyMemoryRuntimeCalled = false;
    const sink = new ScopedLifecycleSink(
      {
        getRepository: () => ({
          find: async () => [],
        }),
      } as never,
      async () => 'user-1',
      async () => ({}),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        run: async (input) => {
          legacyMemoryRuntimeCalled = true;
          return { state: input.state, deferredTasks: [] };
        },
      },
      undefined,
      fixture.executor,
    );

    const resultState = await sink.execute(
      {
        boundary: 'context',
        phase: 'before',
        operationKind: 'assembly',
        operationId: 'op-sink-1',
        runId: 'run-sink-1',
        planRevision: 1,
        projectId: 'proj-1',
        agentId: 'agent-1',
        agentName: 'lilkagent',
        conversationId: 'conv-sink-1',
      },
      { context: { query: 'olá', sections: { instructions: [], memory: [], knowledge: [], files: [] } } },
    );

    expect(legacyMemoryRuntimeCalled).toBe(false);
    expect((resultState.context as { sections: { instructions: string[] } }).sections.instructions.join('\n')).toContain('Regra visível');
  });

  it('imports external memories on demand (CLAUDE.md, AGENTS.md, .cursor/rules/*.mdc, GEMINI.md, .claude/memory/*) via service, script, and CLI without chronicles', async () => {
    const workspace = await createTempDir('lilka-import-memory-');
    await mkdir(join(workspace, '.cursor', 'rules'), { recursive: true });
    await mkdir(join(workspace, '.claude', 'memory'), { recursive: true });
    await writeFile(join(workspace, 'CLAUDE.md'), '# Claude Rules\n- Sempre validar contratos tRPC antes de commitar.\n', 'utf8');
    await writeFile(join(workspace, 'AGENTS.md'), '# Agents Rules\n- Preferir funções pequenas e puras sem comentários inline.\n', 'utf8');
    await writeFile(
      join(workspace, '.cursor', 'rules', 'frontend.mdc'),
      '---\ndescription: "Padrões de UI React"\nglobs: ["src/client/**/*.tsx"]\n---\n- Usar CSS modules para estilos de componentes.\n',
      'utf8',
    );
    await writeFile(join(workspace, 'GEMINI.md'), '# Gemini Guidance\n- Evitar duplicação entre testes unitários e de integração.\n', 'utf8');
    await writeFile(join(workspace, '.claude', 'memory', 'payments-notes.md'), 'Notas antigas do Claude sobre o gateway de pagamentos.\n', 'utf8');

    const first = await importExternalMemories({
      workspaceRoot: workspace,
      targetAgentsRoot: join(workspace, '.agents'),
    });
    expect(first.importedFiles.length).toBeGreaterThanOrEqual(5);
    expect(first.updatedAgentsMd).toBe(true);
    expect(first.updatedBriefMd).toBe(true);
    expect(first.workFiles.length).toBeGreaterThanOrEqual(2);

    const agentsMd = await readFile(join(workspace, '.agents', 'agents.md'), 'utf8');
    expect(agentsMd).toContain('Sempre validar contratos tRPC');
    expect(agentsMd).toContain('Preferir funções pequenas e puras');
    expect(agentsMd).toContain('Usar CSS modules');
    expect(agentsMd).toContain('Evitar duplicação entre testes');

    const briefMd = await readFile(join(workspace, '.agents', 'memory', 'BRIEF.md'), 'utf8');
    expect(briefMd).toContain('CLAUDE.md');
    expect(briefMd).toContain('Padrões de UI React');

    const workEntries = await readdir(join(workspace, '.agents', 'memory', 'work'));
    expect(workEntries.some((name) => name.includes('payments-notes'))).toBe(true);
    expect(existsSync(join(workspace, '.agents', 'memory', 'chronicles'))).toBe(false);

    const second = await importExternalMemories({
      workspaceRoot: workspace,
      targetAgentsRoot: join(workspace, '.agents'),
    });
    expect(second.updatedAgentsMd).toBe(false);
    expect(second.skippedDuplicates).toBeGreaterThan(0);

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

  it('delivers tool_calling_before injected context through ToolSetBuilderAdapter, injects trigger-matched domains on prompt, and runs deterministic fallback extraction and consolidation without a model', async () => {
    const fixture = await setupLilkaHooksFixture();
    const projectAgents = join(fixture.projectWorkspace, '.agents');
    await mkdir(join(projectAgents, 'memory', 'domains', 'payments'), { recursive: true });
    await writeFile(
      join(projectAgents, 'memory', 'domains', 'payments', 'create-payment.md'),
      [
        '---',
        'globs: ["src/payments/**/*.ts"]',
        'triggers: ["POST /v1/payments", "DECLINED_BY_ISSUER"]',
        '---',
        '',
        '# Evento: Criar Pagamento',
        '',
        '## Axiomas',
        '- **[AXI-01] HTTP 200 em recusa:** Gateway X devolve HTTP 200 com corpo de recusa.',
      ].join('\n'),
      'utf8',
    );

    const promptTrigger = await fixture.executor.executeForEvent({
      eventName: 'user_message_before',
      event: {
        boundary: 'context',
        phase: 'before',
        operationId: 'op-trigger-prompt',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-trigger',
      },
      state: {
        context: {
          query: 'Estamos recebendo erro DECLINED_BY_ISSUER no POST /v1/payments',
          cwd: fixture.projectWorkspace,
          sections: { instructions: [], memory: [], knowledge: [], files: [] },
        },
      },
    });
    const promptInjected = ((promptTrigger.state.dotAgentsAppendedContext as Array<{ content: string }>) ?? []).map((e) => e.content).join('\n');
    expect(promptInjected).toContain('AXI-01');

    const { ToolSetBuilderAdapter } = await import('@/server/lilka/messages/outbound/adapters/tool-set-builder.adapter');
    const sink = new ScopedLifecycleSink(
      { getRepository: () => ({ find: async () => [] }) } as never,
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
    const wrapped = (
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
      { agentId: 'agent-1', agentName: 'lilkagent', projectId: 'proj-1', conversationId: 'conv-tool-delivery', generationRunId: 'run-tool-delivery' },
    );
    const toolResult = (await wrapped.file_read.execute({ path: join(fixture.projectWorkspace, 'src', 'payments', 'service.ts') })) as Record<string, unknown>;
    expect(String(toolResult.injectedMemoryContext ?? '')).toContain('AXI-01');

    await fixture.executor.executeForEvent({
      eventName: 'tool_calling_after',
      event: {
        boundary: 'tool',
        phase: 'after',
        operationId: 'op-tool-fact',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-fallback',
        toolName: 'run_shell',
        toolStatus: 'success',
      },
      state: {
        toolInput: { command: 'curl /v1/payments' },
        toolOutput: 'Descoberto que o webhook de cobrança exige header X-Idempotency-Key porque retries duplicavam faturas.',
      },
    });
    await fixture.executor.waitForPendingAsyncHooks();

    await fixture.executor.executeForEvent({
      eventName: 'agent_message_after',
      event: {
        boundary: 'turn',
        phase: 'after',
        operationId: 'op-fallback-turn',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-fallback',
      },
      state: {
        userPrompt: 'Regra: skill deploy-safe deve sempre validar migrações antes de subir produção.',
        assistantText: 'Ok.',
      },
    });
    await fixture.executor.waitForPendingAsyncHooks();

    await fixture.executor.executeForEvent({
      eventName: 'session_end',
      event: {
        boundary: 'run',
        phase: 'after',
        operationId: 'op-fallback-end',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-fallback',
      },
      state: {},
    });
    await fixture.executor.waitForPendingAsyncHooks();

    const factFiles = await readdir(join(projectAgents, 'memory', 'facts'));
    expect(factFiles.length).toBeGreaterThanOrEqual(1);
    const factContent = await readFile(join(projectAgents, 'memory', 'facts', factFiles[0]!), 'utf8');
    expect(factContent).toContain('X-Idempotency-Key');
    expect(factContent).toMatch(/# consolidated-until: \d{2}:\d{2}/);
    expect(existsSync(join(projectAgents, 'skills', 'deploy-safe', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(projectAgents, 'memory', 'BRIEF.md'))).toBe(true);
    expect(existsSync(join(projectAgents, 'memory', 'chronicles'))).toBe(false);
  });

  it('reads canonical .agents/memories/ with fallback to .agents/memory/, eliminates spawnSync, and caches DotAgentsHookLoaderService lookups', async () => {
    const fixture = await setupLilkaHooksFixture();
    const projectAgents = join(fixture.projectWorkspace, '.agents');

    await mkdir(join(projectAgents, 'memories', 'domains', 'checkout'), { recursive: true });
    await mkdir(join(projectAgents, 'memory', 'domains', 'legacy-billing'), { recursive: true });
    await writeFile(join(projectAgents, 'memories', 'BRIEF.md'), 'Canonical memories brief.\n', 'utf8');
    await writeFile(join(projectAgents, 'memory', 'BRIEF.md'), 'Legacy memory brief.\n', 'utf8');
    await writeFile(
      join(projectAgents, 'memories', 'domains', 'checkout', 'overview.md'),
      '---\ntriggers: ["CHECKOUT_CANONICAL"]\n---\nCanonical checkout domain rule.\n',
      'utf8',
    );
    await writeFile(
      join(projectAgents, 'memory', 'domains', 'legacy-billing', 'overview.md'),
      '---\ntriggers: ["LEGACY_BILLING"]\n---\nFallback legacy billing domain rule.\n',
      'utf8',
    );

    const injected = await fixture.executor.executeForEvent({
      eventName: 'user_message_before',
      event: {
        boundary: 'context',
        phase: 'before',
        operationId: 'op-canonical-mem',
        planRevision: 1,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-canonical-mem',
      },
      state: {
        context: {
          query: 'Need CHECKOUT_CANONICAL and LEGACY_BILLING rules',
          cwd: fixture.projectWorkspace,
          sections: { instructions: [], memory: [], knowledge: [], files: [] },
        },
      },
    });
    const memoryContent = ((injected.state.dotAgentsAppendedContext as Array<{ section: string; content: string }>) ?? [])
      .filter((entry) => entry.section === 'memory')
      .map((entry) => entry.content)
      .join('\n');
    expect(memoryContent).toContain('Canonical memories brief.');
    expect(memoryContent).not.toContain('Legacy memory brief.');
    expect(memoryContent).toContain('### Domain checkout/overview.md (project)');
    expect(memoryContent).toContain('Canonical checkout domain rule.');
    expect(memoryContent).toContain('### Domain legacy-billing/overview.md (project)');
    expect(memoryContent).toContain('Fallback legacy billing domain rule.');

    const searchHelperSource = await readFile(join(fixture.userRoot, 'hooks', 'lilka-hooks', '_search.ts'), 'utf8');
    expect(searchHelperSource).not.toContain('spawnSync');
    expect(searchHelperSource).toContain('searchFixedTextWithRipgrepAsync');

    const bindingsFirst = await fixture.loader.readAgentBindings({ projectId: 'proj-1', agentName: 'lilkagent' });
    const bindingsSecond = await fixture.loader.readAgentBindings({ projectId: 'proj-1', agentName: 'lilkagent' });
    expect(bindingsSecond).toBe(bindingsFirst);

    const resolvedFirst = await fixture.loader.resolveHooksForAgentEvent({
      projectId: 'proj-1',
      agentName: 'lilkagent',
      event: 'tool_calling_before',
    });
    const resolvedSecond = await fixture.loader.resolveHooksForAgentEvent({
      projectId: 'proj-1',
      agentName: 'lilkagent',
      event: 'tool_calling_before',
    });
    expect(resolvedSecond.hooks.map((h) => h.ref)).toEqual(resolvedFirst.hooks.map((h) => h.ref));
    expect(resolvedSecond.hooks[0]?.hook).toBe(resolvedFirst.hooks[0]?.hook);

    // Editing AGENT.md on disk invalidates bindings cache immediately via mtime/size stat check
    const agentPath = join(projectAgents, 'agents', 'lilkagent', 'AGENT.md');
    await writeFile(agentPath, '---\nschema: 1\nname: lilkagent\nsupport_model: openai/gpt-5-mini\nhook_pack: lilka-hooks\n---\nUpdated prompt.\n', 'utf8');
    const bindingsAfterDiskEdit = await fixture.loader.readAgentBindings({ projectId: 'proj-1', agentName: 'lilkagent' });
    expect(bindingsAfterDiskEdit).not.toBe(bindingsFirst);
    expect(bindingsAfterDiskEdit?.supportModel).toBe('openai/gpt-5-mini');
  });
});
