import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DotAgentsHookLoaderService } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { DotAgentsTsHookExecutorService } from '@/server/lilka/hooks/application/services/dotagents-ts-hook-executor.service';
import { DotAgentsHooksSeed } from '@/server/lilka/hooks/outbound/migration/dotagents-hooks.seed';
import { LILKA_HOOKS_PACK_SLUG } from '@/server/lilka/hooks/outbound/packs/lilka-hooks';
import { DotAgentsSdkSyncService } from '@/server/shared/dotagents';
import type { DotAgentsContext, DotAgentsDecisionsClient, DotAgentsEvalProposalSummary } from '@/shared/dotagents-sdk';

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

function createSilentLogger() {
  return {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  } as never;
}

interface CapturedModelCall {
  readonly slot: 'model' | 'supportModel';
  readonly system?: string;
  readonly prompt?: string;
  readonly lilkaInternalEnv?: string;
}

async function setupEvalsFixture(options?: {
  decisions?: DotAgentsDecisionsClient;
  supportResponder?: (prompt: string, system?: string) => string;
  primaryResponder?: (prompt: string, system?: string) => string;
  openProposals?: DotAgentsEvalProposalSummary[];
  userName?: string;
  cwd?: 'project' | 'subproject';
}) {
  const userRoot = await createTempDir('lilka-evals-user-');
  const projectWorkspace = await createTempDir('lilka-evals-project-');
  const subprojectDir = join(projectWorkspace, 'packages', 'billing');
  await mkdir(join(subprojectDir, '.agents'), { recursive: true });
  process.env.LILKA_AGENTS_HOME = userRoot;

  const modelCalls: CapturedModelCall[] = [];
  const proposedItems: Array<Record<string, unknown>> = [];
  const listedCalls: Array<Record<string, unknown> | undefined> = [];

  const fakeDataSource = {
    getRepository: () => ({
      findOneBy: async ({ id }: { id: string }) =>
        id === 'proj-1'
          ? {
              id: 'proj-1',
              localFolderPath: projectWorkspace,
              subprojects: [{ name: 'billing', path: 'packages/billing' }],
            }
          : null,
      findOne: async () => ({ id: 'agent-1', name: 'lilkagent' }),
      find: async () => [],
    }),
  };

  const sdkSync = new DotAgentsSdkSyncService();
  const loader = new DotAgentsHookLoaderService(fakeDataSource as never, sdkSync);
  await new DotAgentsHooksSeed(loader, sdkSync).runBootstrap();

  const agentDir = join(projectWorkspace, '.agents', 'agents', 'lilkagent');
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, 'AGENT.md'), `---\nschema: 1\nname: lilkagent\nhook_pack: ${LILKA_HOOKS_PACK_SLUG}\n---\n\nPrimary agent\n`, 'utf8');

  const evalsHost = {
    list: async (input?: Record<string, unknown>) => {
      listedCalls.push(input);
      return [...(options?.openProposals ?? [])];
    },
    propose: async (input: Record<string, unknown>) => {
      proposedItems.push(input);
      return {
        id: `prop-${proposedItems.length}`,
        title: String(input.title ?? ''),
        targetType: String(input.targetType ?? 'agent_prompt'),
        targetId: typeof input.targetId === 'string' ? input.targetId : null,
        status: 'pending',
      };
    },
  };

  const contextFactory = {
    build: async (input: {
      agentsRoot: string;
      projectRoot?: string | null;
      conversationId?: string | null;
      actor?: DotAgentsContext['actor'];
      host?: Record<string, unknown>;
    }): Promise<DotAgentsContext<Record<string, unknown>>> => ({
      model: {
        id: 'primary/claude-sonnet',
        provider: 'anthropic',
        generateText: async ({ prompt, system }) => {
          modelCalls.push({ slot: 'model', prompt, system, lilkaInternalEnv: process.env.LILKA_INTERNAL });
          return { text: options?.primaryResponder ? options.primaryResponder(prompt ?? '', system) : 'NONE' };
        },
        generateObject: async ({ schema }) => ({ object: schema.parse({}) }),
      },
      ...(options?.supportResponder
        ? {
            supportModel: {
              id: 'support/gemini-flash',
              provider: 'google',
              generateText: async ({ prompt, system }) => {
                modelCalls.push({ slot: 'supportModel', prompt, system, lilkaInternalEnv: process.env.LILKA_INTERNAL });
                return { text: options.supportResponder!(prompt ?? '', system) };
              },
              generateObject: async ({ schema }) => ({ object: schema.parse({}) }),
            },
          }
        : {}),
      ...(options?.decisions ? { decisions: options.decisions } : {}),
      actor: input.actor ?? { kind: 'agent', id: 'agent-1', name: 'lilkagent', depth: 0 },
      workspace: {
        projectId: 'proj-1',
        projectRoot: projectWorkspace,
        agentsRoot: input.agentsRoot,
        globalAgentsRoot: userRoot,
        cwd: options?.cwd === 'subproject' ? subprojectDir : projectWorkspace,
        subprojects: [{ name: 'billing', path: 'packages/billing', root: subprojectDir }],
      },
      session: {
        runId: 'run-evals',
        conversationId: input.conversationId ?? 'conv-evals',
        taskId: null,
        principal: 'user-1',
        userName: options?.userName ?? 'Lucas Silva',
      },
      log: createSilentLogger(),
      host: input.host ?? {},
    }),
  };

  const buildHostCapabilities = (capabilities: readonly string[]) => (capabilities.includes('evals') ? { evals: evalsHost } : {});

  const executor = new DotAgentsTsHookExecutorService(createSilentLogger(), loader, contextFactory as never, fakeDataSource as never);
  return {
    userRoot,
    projectWorkspace,
    subprojectDir,
    executor,
    modelCalls,
    proposedItems,
    listedCalls,
    buildHostCapabilities,
  };
}

describe('lilka-hooks evals subsystem', () => {
  it('routes retroactive signals by scope into append-only TXT files (no JSON, no improvements.md) using isolated context and never invokes improvements during the turn', async () => {
    const fixture = await setupEvalsFixture({
      cwd: 'subproject',
      supportResponder: (prompt) => {
        if (prompt.includes('billing')) {
          return 'CORRECTION | eixo:tool | escopo:subproject | Usuario corrigiu que testes do billing exigem flag --isolated no comando';
        }
        return 'CORRECTION | eixo:prompt | escopo:user | Usuario prefere respostas sem introducoes longas e em paragrafos curtos';
      },
    });

    await fixture.executor.executeForEvent({
      eventName: 'agent_message_after',
      event: {
        boundary: 'turn',
        phase: 'after',
        operationId: 'turn-1',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-scope',
      },
      state: {
        previousUserPrompt: 'Rode os testes do billing',
        previousAssistantText: 'Executei bun test sem flags e falhou por estado compartilhado.',
        userPrompt: 'Voce esqueceu de passar --isolated ao rodar testes do billing, corrija isso.',
        assistantText: 'Entendido, reexecutando com --isolated.',
      },
      buildHostCapabilities: fixture.buildHostCapabilities,
    });
    await fixture.executor.waitForPendingAsyncHooks();

    await fixture.executor.executeForEvent({
      eventName: 'agent_message_after',
      event: {
        boundary: 'turn',
        phase: 'after',
        operationId: 'turn-2',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-scope',
      },
      state: {
        previousUserPrompt: 'Explique o erro',
        previousAssistantText: 'Claro! Aqui vai uma longa explicacao detalhada...',
        userPrompt: 'Pare de escrever introducoes longas, seja curto e direto.',
        assistantText: 'Corrigido.',
      },
      buildHostCapabilities: fixture.buildHostCapabilities,
    });
    await fixture.executor.waitForPendingAsyncHooks();

    expect(fixture.proposedItems.length).toBe(0);
    expect(fixture.listedCalls.length).toBe(0);

    const evalCalls = fixture.modelCalls.filter((call) => call.system?.includes('ANTI-BIAS RUBRIC'));
    expect(evalCalls.length).toBe(2);
    expect(evalCalls.every((call) => call.slot === 'supportModel')).toBe(true);
    expect(evalCalls.every((call) => call.lilkaInternalEnv === '1')).toBe(true);
    expect(evalCalls[0]?.prompt).toContain('PREVIOUS_USER_TURN: Rode os testes do billing');
    expect(evalCalls[0]?.prompt).toContain('CURRENT_USER_REACTION:');

    const subprojectEvalDir = join(fixture.subprojectDir, '.agents', 'evals', 'signals');
    const subFiles = await readdir(subprojectEvalDir);
    expect(subFiles.length).toBe(1);
    expect(subFiles[0]).toMatch(/^\d{4}-\d{2}-\d{2}-lucas\.txt$/);
    const subContent = await readFile(join(subprojectEvalDir, subFiles[0]), 'utf8');
    expect(subContent).toMatch(/^\[\d{2}:\d{2}\] CORRECTION \| eixo:tool \| Usuario corrigiu que testes do billing exigem flag --isolated no comando/m);

    const userEvalDir = join(fixture.userRoot, 'evals', 'signals');
    const userFiles = await readdir(userEvalDir);
    expect(userFiles.length).toBe(1);
    expect(userFiles[0]).toMatch(/^\d{4}-\d{2}-\d{2}\.txt$/);
    const userContent = await readFile(join(userEvalDir, userFiles[0]), 'utf8');
    expect(userContent).toMatch(/^\[\d{2}:\d{2}\] CORRECTION \| eixo:prompt \| Usuario prefere respostas sem introducoes longas/m);

    expect(existsSync(join(fixture.projectWorkspace, '.agents', 'improvements.md'))).toBe(false);
    expect(existsSync(join(fixture.userRoot, 'improvements.md'))).toBe(false);
    expect(subFiles.some((name) => name.endsWith('.json'))).toBe(false);
    expect(userFiles.some((name) => name.endsWith('.json'))).toBe(false);
  });

  it('supports decisions model gating, configurable fallback to agent model in isolated context, ignores irony/noise, and honors LILKA_INTERNAL=1', async () => {
    let decisionCalls = 0;
    const decisions: DotAgentsDecisionsClient = {
      predicate: async () => ({ value: false, probability: 0.1 }),
      score: async () => ({ expected: 0.2, probabilities: {} }),
      choice: async ({ state }) => {
        decisionCalls += 1;
        if (state.includes('sqn')) return { selectedId: 'NONE', abstained: false, confidence: 0.95 };
        return { selectedId: 'NONE', abstained: false, confidence: 0.9 };
      },
    };

    const fixture = await setupEvalsFixture({
      decisions,
      primaryResponder: () => 'NEGATIVE | eixo:hook | escopo:project | Hook de compactacao removeu evidencia critica do erro',
    });

    await fixture.executor.executeForEvent({
      eventName: 'agent_message_after',
      event: {
        boundary: 'turn',
        phase: 'after',
        operationId: 'turn-irony',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-irony',
      },
      state: {
        previousUserPrompt: 'Ajuste o layout',
        previousAssistantText: 'Pronto.',
        userPrompt: 'Nossa que genial sqn haha',
        assistantText: 'Vou revisar.',
      },
      buildHostCapabilities: fixture.buildHostCapabilities,
    });
    await fixture.executor.waitForPendingAsyncHooks();
    expect(decisionCalls).toBe(1);
    expect(existsSync(join(fixture.projectWorkspace, '.agents', 'evals'))).toBe(false);

    await writeFile(join(fixture.projectWorkspace, '.agents', 'config.yaml'), 'eval_model_preference: agent\n', 'utf8');
    await fixture.executor.executeForEvent({
      eventName: 'agent_message_after',
      event: {
        boundary: 'turn',
        phase: 'after',
        operationId: 'turn-agent-fallback',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-agent-pref',
      },
      state: {
        previousUserPrompt: 'Investigue o erro de build',
        previousAssistantText: 'Nao vi o erro original.',
        userPrompt: 'O hook de compactacao apagou a stack trace real do erro!',
        assistantText: 'Vou corrigir.',
      },
      buildHostCapabilities: fixture.buildHostCapabilities,
    });
    await fixture.executor.waitForPendingAsyncHooks();

    const primaryEvalCall = fixture.modelCalls.find((call) => call.slot === 'model' && call.system?.includes('ANTI-BIAS RUBRIC'));
    expect(primaryEvalCall).toBeDefined();
    expect(primaryEvalCall?.lilkaInternalEnv).toBe('1');
    const projectEvalDir = join(fixture.projectWorkspace, '.agents', 'evals');
    const files = await readdir(projectEvalDir);
    expect(files.length).toBe(1);

    process.env.LILKA_INTERNAL = '1';
    const bypassed = await fixture.executor.executeForEvent({
      eventName: 'agent_message_after',
      event: {
        boundary: 'turn',
        phase: 'after',
        operationId: 'turn-bypass',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-bypass',
      },
      state: {
        previousUserPrompt: 'A',
        previousAssistantText: 'B',
        userPrompt: 'Errado!',
        assistantText: 'C',
      },
      buildHostCapabilities: fixture.buildHostCapabilities,
    });
    expect(bypassed.traces).toEqual([]);
  });

  it('consolidates pending evals at session_end, deduplicates against memory/skills/open proposals, calls improvements.propose only for valid items, and advances checkpoint', async () => {
    const fixture = await setupEvalsFixture({
      openProposals: [
        {
          id: 'open-1',
          title: 'Validar webhook signature hmac antes de processar payload',
          targetType: 'skill',
          targetId: null,
          targetName: 'payments',
          rationale: 'Evitar falhas de autenticacao em webhooks de pagamento',
          status: 'pending',
          projectId: 'proj-1',
        },
      ],
      supportResponder: (_prompt, system) => {
        if (system?.includes('eval judge')) {
          return [
            'PROPOSE | target:agent_prompt | axis:tool | title:Passar flag --isolated nos testes de integracao do modulo de filas | rationale:Correcao explicita do usuario apos falha de estado compartilhado | change:Instruir lilkagent a sempre usar --isolated ao executar suite de filas | validation:Rodar suite de filas duas vezes seguidas sem flake | risk:Baixo risco de latencia adicional',
          ].join('\n');
        }
        return 'NONE';
      },
    });

    await mkdir(join(fixture.projectWorkspace, '.agents', 'memory'), { recursive: true });
    await writeFile(join(fixture.projectWorkspace, '.agents', 'agents.md'), '- Sempre executar typecheck antes de encerrar entregas de backend.\n', 'utf8');
    await mkdir(join(fixture.projectWorkspace, '.agents', 'skills', 'deploy-check'), { recursive: true });
    await writeFile(
      join(fixture.projectWorkspace, '.agents', 'skills', 'deploy-check', 'SKILL.md'),
      '---\ndescription: Checklist de deploy seguro\n---\n\nSempre validar migracoes pendentes antes de publicar release.\n',
      'utf8',
    );

    const evalDir = join(fixture.projectWorkspace, '.agents', 'evals', 'signals');
    await mkdir(evalDir, { recursive: true });
    const evalFile = join(evalDir, '2026-12-23-lucas.txt');
    await writeFile(
      evalFile,
      [
        '[09:00] CORRECTION | eixo:prompt | Antigo ja consolidado antes do checkpoint',
        '# consolidated-until: 09:05',
        '[10:00] POSITIVE | eixo:prompt | Ficou excelente a explicacao clara',
        '[10:10] CORRECTION | eixo:memoria | Sempre executar typecheck antes de encerrar entregas de backend',
        '[10:15] CORRECTION | eixo:skill | Sempre validar migracoes pendentes antes de publicar release',
        '[10:20] CORRECTION | eixo:skill | Validar webhook signature hmac antes de processar payload de pagamento',
        '[10:30] CORRECTION | eixo:tool | Testes de integracao do modulo de filas falham sem flag --isolated por estado compartilhado',
      ].join('\n') + '\n',
      'utf8',
    );

    await fixture.executor.executeForEvent({
      eventName: 'session_end',
      event: {
        boundary: 'run',
        phase: 'after',
        operationId: 'session-end-1',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-consolidate',
      },
      state: {},
      buildHostCapabilities: fixture.buildHostCapabilities,
    });
    await fixture.executor.waitForPendingAsyncHooks();

    expect(fixture.listedCalls.length).toBeGreaterThanOrEqual(1);
    expect(fixture.proposedItems.length).toBe(1);
    expect(fixture.proposedItems[0]).toMatchObject({
      projectId: 'proj-1',
      targetType: 'agent_prompt',
      title: 'Passar flag --isolated nos testes de integracao do modulo de filas',
      metadata: expect.objectContaining({
        requiresReview: true,
        origin: 'lilka-hooks/consolidate_evals',
      }),
    });

    const judgeCall = fixture.modelCalls.find((call) => call.system?.includes('eval judge'));
    expect(judgeCall).toBeDefined();
    const evalSignalsSection = (judgeCall?.prompt ?? '').split('OPEN_PROPOSALS:')[0] ?? '';
    expect(evalSignalsSection).not.toContain('Antigo ja consolidado');
    expect(evalSignalsSection).not.toContain('Ficou excelente');
    expect(evalSignalsSection).not.toContain('Sempre executar typecheck');
    expect(evalSignalsSection).not.toContain('migracoes pendentes');
    expect(evalSignalsSection).not.toContain('webhook signature hmac');
    expect(evalSignalsSection).toContain('--isolated');

    const updatedEvalContent = await readFile(evalFile, 'utf8');
    const checkpoints = updatedEvalContent.match(/^# consolidated-until: \d{2}:\d{2}$/gm) ?? [];
    expect(checkpoints.length).toBe(2);

    await fixture.executor.executeForEvent({
      eventName: 'session_end',
      event: {
        boundary: 'run',
        phase: 'after',
        operationId: 'session-end-2',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-consolidate',
      },
      state: {},
      buildHostCapabilities: fixture.buildHostCapabilities,
    });
    await fixture.executor.waitForPendingAsyncHooks();

    expect(fixture.proposedItems.length).toBe(1);
    expect(existsSync(join(fixture.projectWorkspace, '.agents', 'improvements.md'))).toBe(false);
  });

  it('recommend_eval_on_change never blocks file mutations and emits a gentle eval recommendation when suite is absent', async () => {
    const fixture = await setupEvalsFixture({});
    const result = await fixture.executor.executeForEvent({
      eventName: 'tool_calling_after',
      event: {
        boundary: 'tool',
        phase: 'after',
        operationId: 'tool-after-1',
        planRevision: 0,
        projectId: 'proj-1',
        agentName: 'lilkagent',
        conversationId: 'conv-recommend',
      },
      state: {
        toolName: 'edit_file',
        toolInput: { path: join(fixture.projectWorkspace, '.agents', 'skills', 'billing-audit', 'SKILL.md') },
        toolOutput: { success: true },
      },
      buildHostCapabilities: fixture.buildHostCapabilities,
    });
    await fixture.executor.waitForPendingAsyncHooks();
    expect(result.blocked).toBeFalsy();
    const patchedOutput = result.state.toolOutput as Record<string, unknown> | undefined;
    expect(String(patchedOutput?.evalRecommendation ?? '')).toContain('billing-audit');
    expect(String(patchedOutput?.evalRecommendation ?? '')).toContain('lilka-evals');
  });
});
