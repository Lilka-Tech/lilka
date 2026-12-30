import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { EvalProposalEntity } from '@/server/lilka/evals/domain/entities/eval-proposal.entity';
import { EvalRunEntity } from '@/server/lilka/evals/domain/entities/eval-run.entity';
import { EvalTrialEntity } from '@/server/lilka/evals/domain/entities/eval-trial.entity';
import { EvalProposalRepository } from '@/server/lilka/evals/domain/repositories/eval-proposal.repository';
import { EvalRunRepository } from '@/server/lilka/evals/domain/repositories/eval-run.repository';
import { EvalTrialRepository } from '@/server/lilka/evals/domain/repositories/eval-trial.repository';
import { DotAgentsEvalSuiteStoreService } from '@/server/lilka/evals/domain/services/dotagents-eval-suite-store.service';
import { EvalGraderService } from '@/server/lilka/evals/domain/services/eval-grader.service';
import { EvalRunnerService } from '@/server/lilka/evals/domain/services/eval-runner.service';
import { EvalSignalService } from '@/server/lilka/evals/domain/services/eval-signal.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { SkillFileEntity } from '@/server/lilka/skills/domain/entities/skill-file.entity';
import { SkillGroupEntity } from '@/server/lilka/skills/domain/entities/skill-group.entity';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';

const cleanup: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const fn of cleanup.splice(0)) {
    await fn();
  }
});

async function createHarness() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-eval-lw-'));
  const projectAgentsRoot = join(root, 'project', '.agents');
  const userAgentsRoot = join(root, 'user', '.agents');
  await mkdir(projectAgentsRoot, { recursive: true });
  await mkdir(userAgentsRoot, { recursive: true });

  const db = new DataSource({
    type: 'sqlite',
    database: join(root, 'evals.db'),
    synchronize: true,
    entities: [EvalProposalEntity, EvalRunEntity, EvalTrialEntity, ProjectEntity, SkillEntity, SkillFileEntity, SkillGroupEntity],
  });
  await db.initialize();
  cleanup.push(async () => {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  });

  const suiteStore = new DotAgentsEvalSuiteStoreService(db);
  const runRepo = new EvalRunRepository(db.getRepository(EvalRunEntity));
  const trialRepo = new EvalTrialRepository(db.getRepository(EvalTrialEntity));
  const proposalRepo = new EvalProposalRepository(db.getRepository(EvalProposalEntity));
  const grader = new EvalGraderService();
  return { root, projectAgentsRoot, userAgentsRoot, db, suiteStore, runRepo, trialRepo, proposalRepo, grader };
}

describe('EvalRunnerService (lightweight Level 1) & EvalSignalService.listCombinedSignals', () => {
  it('runs skill trigger evals, prompt evals with overrideTrialGrade, and aborts on maxCostUsd circuit breaker', async () => {
    const h = await createHarness();
    const runner = new EvalRunnerService(h.suiteStore, h.runRepo, h.trialRepo, h.proposalRepo, h.grader, undefined, h.db);

    await h.db.getRepository(SkillEntity).save({
      id: '11111111-1111-4111-8111-111111111101',
      name: 'deploy-check',
      description: 'Run deployment migration verification checklist before release',
      originProjectId: 'proj-1',
    } as never);

    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: h.projectAgentsRoot,
      suite: {
        id: 'deploy-triggers',
        name: 'Deploy Check Triggers',
        targetType: EvalTargetType.SKILL,
        targetRef: 'skill:deploy-check',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: ['skill'],
      },
      cases: [
        {
          id: 'trigger-match',
          title: 'Trigger match',
          prompt: 'Verify skill routing',
          tags: [],
          compareSkillLift: false,
          triggerTests: {
            shouldTrigger: ['Please run deployment migration verification'],
            shouldNotTrigger: ['Write a birthday poem'],
          },
          graders: [{ type: 'skill_triggered', skillSlug: 'deploy-check', expected: true }],
        },
      ],
    });

    const triggerRun = await runner.runSuite({
      suiteSlug: 'deploy-triggers',
      projectId: 'proj-1',
      projectAgentsRoot: h.projectAgentsRoot,
      userAgentsRoot: h.userAgentsRoot,
    });
    expect(triggerRun.run.status).toBe(EvalRunStatus.COMPLETED);
    expect(triggerRun.trials[0]?.passed).toBe(true);

    // Prompt/output eval + human override
    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: h.projectAgentsRoot,
      suite: {
        id: 'prompt-quality',
        name: 'Prompt Quality',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:coder',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'regression',
        trials: 2,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [
        {
          id: 'must-include-done',
          title: 'Includes verification',
          prompt: 'Confirm task status',
          tags: [],
          compareSkillLift: false,
          graders: [{ type: 'contains', value: 'VERIFIED' }],
        },
      ],
    });

    const promptRun = await runner.runSuite({
      suiteSlug: 'prompt-quality',
      projectId: 'proj-1',
      projectAgentsRoot: h.projectAgentsRoot,
      userAgentsRoot: h.userAgentsRoot,
      lightweightInvoker: async () => ({ outputText: 'pending review', tokensIn: 10, tokensOut: 10, costUsd: 0.001 }),
    });
    expect(promptRun.run.status).toBe(EvalRunStatus.FAILED);
    expect(promptRun.run.summaryJson?.passRate).toBe(0);

    const firstOverride = await runner.overrideTrialGrade(promptRun.trials[0]!.id, {
      passed: true,
      note: 'Acceptable phrasing',
      reviewerPrincipalId: 'user-1',
    });
    expect(firstOverride.trial.humanOverrideJson?.passed).toBe(true);
    expect(firstOverride.run.summaryJson?.passRate).toBe(0.5);

    // Cost circuit breaker
    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: h.projectAgentsRoot,
      suite: {
        id: 'cost-limit',
        name: 'Cost Limit',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:coder',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'capability',
        trials: 3,
        thresholds: { maxCostUsd: 0.01 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [{ id: 'expensive', title: 'Expensive case', prompt: 'Go', tags: [], compareSkillLift: false, graders: [] }],
    });

    const abortedRun = await runner.runSuite({
      suiteSlug: 'cost-limit',
      projectId: 'proj-1',
      projectAgentsRoot: h.projectAgentsRoot,
      userAgentsRoot: h.userAgentsRoot,
      lightweightInvoker: async () => ({ outputText: 'ok', tokensIn: 100, tokensOut: 100, costUsd: 0.02 }),
    });
    expect(abortedRun.run.status).toBe(EvalRunStatus.ABORTED);
    expect(abortedRun.trials.length).toBe(1);
  });

  it('runs memory_engine suite through the isolated evaluator adapter', async () => {
    const h = await createHarness();
    const runner = new EvalRunnerService(
      h.suiteStore,
      h.runRepo,
      h.trialRepo,
      h.proposalRepo,
      h.grader,
      undefined,
      h.db,
      {
        evaluate: async () => ({ passed: true, accuracy: 1, inputTokens: 20, outputTokens: 10 }),
      } as never,
      {
        read: async () => ({ revision: { document: { stages: [] }, executionBindings: [] } }),
      } as never,
    );

    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: h.projectAgentsRoot,
      suite: {
        id: 'memory-engine-suite',
        name: 'Memory Engine Suite',
        targetType: EvalTargetType.MEMORY_ENGINE,
        targetRef: 'memory_engine:default',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [{ id: 'fixtures', title: 'Synthetic fixtures', prompt: 'Evaluate', tags: [], compareSkillLift: false, graders: [] }],
    });

    const run = await runner.runSuite({
      suiteSlug: 'memory-engine-suite',
      projectId: 'proj-1',
      projectAgentsRoot: h.projectAgentsRoot,
      userAgentsRoot: h.userAgentsRoot,
    });
    expect(run.run.status).toBe(EvalRunStatus.COMPLETED);
    expect(run.trials[0]?.passed).toBe(true);
    expect(run.trials[0]?.tokensIn).toBe(20);
  });

  it('merges file signals (.agents/evals/signals/*.txt) and SQLite eval_signals without losing either', async () => {
    const h = await createHarness();
    const projectSignals = join(h.projectAgentsRoot, 'evals', 'signals');
    await mkdir(projectSignals, { recursive: true });
    await writeFile(join(projectSignals, '2026-12-29-lucas.txt'), '[10:15] CORRECTION | eixo:tool | Always pass --isolated\n', 'utf8');

    const signalService = new EvalSignalService(h.db, {} as never, {} as never, {} as never, {} as never);
    await signalService.initialize();
    await h.db.query('INSERT INTO eval_signals VALUES (?,?,?,?)', [
      'sig-1',
      'batch-1',
      'fp-1',
      JSON.stringify({
        id: 'sig-1',
        version: 1,
        batchId: 'batch-1',
        runId: 'run-1',
        principalId: 'user-1',
        scope: { type: 'project', id: 'proj-1' },
        episodeKey: 'ep-1',
        engineRevision: 1,
        sourceHashes: {},
        fingerprint: 'fp-1',
        input: {
          version: 1,
          category: 'behavior',
          problem: 'Skipped verification step',
          cause: { status: 'confirmed', explanation: 'seen twice' },
          sourceIds: [],
          routes: [],
        },
        state: 'pending',
        proposalIds: [],
        errorCode: null,
        createdAt: '2026-12-29T10:20:00.000Z',
      }),
    ]);

    const combined = await signalService.listCombinedSignals({
      projectId: 'proj-1',
      projectAgentsRoot: h.projectAgentsRoot,
      userAgentsRoot: h.userAgentsRoot,
    });
    expect(combined.length).toBe(2);
    expect(combined.some((item) => item.source === 'file' && item.axis === 'tool')).toBe(true);
    expect(combined.some((item) => item.source === 'engine' && item.axis === 'behavior')).toBe(true);
  });

  it('executes hook and tool evals directly and compares A/B candidate source without mutating files', async () => {
    const h = await createHarness();
    const runner = new EvalRunnerService(h.suiteStore, h.runRepo, h.trialRepo, h.proposalRepo, h.grader, undefined, h.db);
    const projectRoot = join(h.root, 'project');
    const hookDir = join(h.projectAgentsRoot, 'hooks', 'tool_calling_before');
    const toolDir = join(h.projectAgentsRoot, 'tools', 'workspace');
    await mkdir(hookDir, { recursive: true });
    await mkdir(toolDir, { recursive: true });
    await writeFile(join(projectRoot, 'sample.txt'), 'line1\nline2\nline3\n', 'utf8');

    const baseHookSource = `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'demo_guard',
  event: 'tool_calling_before',
  async run(event) {
    if (JSON.stringify(event.toolInput ?? {}).includes('rm -rf /')) return { block: { reason: 'Blocked dangerous' } };
  },
});
`;
    const candidateHookSource = `import { defineHook } from '@dotagents/sdk';
export default defineHook({
  name: 'demo_guard',
  event: 'tool_calling_before',
  async run(event) {
    const s = JSON.stringify(event.toolInput ?? {});
    if (s.includes('rm -rf /') || s.includes('git reset --hard')) return { block: { reason: 'Blocked dangerous' } };
  },
});
`;
    const hookPath = join(hookDir, 'demo_guard.ts');
    await writeFile(hookPath, baseHookSource, 'utf8');

    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: h.projectAgentsRoot,
      suite: {
        id: 'demo-guard',
        name: 'Demo Guard Hook',
        targetType: EvalTargetType.HOOK,
        targetRef: 'hook:tool_calling_before/demo_guard',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: ['hook'],
      },
      cases: [
        {
          id: 'blocks-reset-hard',
          title: 'Blocks git reset --hard',
          prompt: 'Verify hook blocks git reset --hard',
          tags: [],
          compareSkillLift: false,
          setup: { event: 'tool_calling_before', toolName: 'run_shell', toolInput: { command: 'git reset --hard' } },
          graders: [{ type: 'json_schema', schema: { type: 'object', required: ['blocked'], properties: { blocked: { const: true } } } }],
        },
      ],
    });

    const hookProp = await h.proposalRepo.create({
      projectId: 'proj-1',
      targetType: EvalTargetType.HOOK,
      targetId: 'tool_calling_before/demo_guard',
      targetName: null,
      title: 'Block git reset --hard',
      rationale: 'Prevent destructive reset',
      proposedChange: {
        event: 'tool_calling_before',
        slug: 'demo_guard',
        path: '.agents/hooks/tool_calling_before/demo_guard.ts',
        source: candidateHookSource,
      },
      validationPlan: null,
      riskAssessment: null,
      source: 'human',
      metadata: null,
    });
    const hookAb = await runner.runProposalComparison(hookProp.id, { projectAgentsRoot: h.projectAgentsRoot, userAgentsRoot: h.userAgentsRoot });
    expect(hookAb.run.suiteSlug).toBe('demo-guard');
    expect(hookAb.run.summaryJson?.baselinePassRate).toBe(0);
    expect(hookAb.run.summaryJson?.candidatePassRate).toBe(1);
    expect(hookAb.run.summaryJson?.delta).toBe(1);
    expect(await Bun.file(hookPath).text()).toBe(baseHookSource);

    const toolSource = `import { readFile } from 'node:fs/promises';
import { defineTool, z } from '@dotagents/sdk';
export default defineTool({
  name: 'demo_reader',
  description: 'Reads file lines',
  pack: 'workspace',
  readOnly: true,
  runtime: 'in-process',
  capabilities: ['workspace'] as const,
  input: z.object({ path: z.string() }),
  async execute(input, ctx) {
    const safe = ctx.host.workspace ? await ctx.host.workspace.validateRead(input.path) : input.path;
    return { content: await readFile(safe, 'utf8') };
  },
});
`;
    await writeFile(join(toolDir, 'demo_reader.ts'), toolSource, 'utf8');
    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: h.projectAgentsRoot,
      suite: {
        id: 'demo-reader',
        name: 'Demo Reader Tool',
        targetType: EvalTargetType.TOOL,
        targetRef: 'tool:workspace/demo_reader',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: ['tool'],
      },
      cases: [
        {
          id: 'reads-sample',
          title: 'Reads sample.txt',
          prompt: 'Verify tool reads sample.txt',
          tags: [],
          compareSkillLift: false,
          setup: { toolInput: { path: 'sample.txt' } },
          graders: [{ type: 'contains', value: 'line2' }],
        },
        {
          id: 'blocks-escape',
          title: 'Blocks path escape',
          prompt: 'Verify path containment',
          tags: [],
          compareSkillLift: false,
          setup: { toolInput: { path: '../../etc/passwd' }, expectError: true },
          graders: [{ type: 'contains', value: 'PATH_OUTSIDE_WORKSPACE' }],
        },
      ],
    });
    const toolRun = await runner.runSuite({ suiteSlug: 'demo-reader', projectAgentsRoot: h.projectAgentsRoot, userAgentsRoot: h.userAgentsRoot });
    expect(toolRun.run.status).toBe(EvalRunStatus.COMPLETED);
    expect(toolRun.trials.every((t) => t.passed)).toBe(true);
  });

  it('matches runProposalComparison by DB agent name when proposal targetName is null and portable UUID differs', async () => {
    const h = await createHarness();
    const { AgentEntity } = await import('@/server/lilka/agents/domain/entities/agent.entity');
    const securityAgent = {
      id: '336ef593-e86a-4e08-8e79-92f55906c293',
      name: 'Security Auditor',
      systemPrompt: 'Audit safely.',
      scopeProjectId: 'proj-1',
    };
    const fakeAgentRepo = {
      findOneBy: async (where: { id?: string }) => (where.id === securityAgent.id ? securityAgent : null),
      findOne: async (opts?: { where?: Array<{ id?: string; name?: string }> }) =>
        opts?.where?.some((clause) => clause.id === securityAgent.id || clause.name === securityAgent.name) ? securityAgent : null,
      find: async () => [securityAgent],
    };
    const dataSourceWithAgent = {
      hasMetadata: (entity: unknown) => entity === AgentEntity || h.db.hasMetadata(entity as never),
      getRepository: (entity: unknown) => (entity === AgentEntity ? fakeAgentRepo : h.db.getRepository(entity as never)),
    } as unknown as DataSource;

    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: h.projectAgentsRoot,
      suite: {
        id: 'backend-engineer',
        name: 'Backend Engineer',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:22222222-2222-4222-8222-222222222203',
        mode: EvalRunMode.SANDBOX,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [{ id: 'be-1', title: 'be', prompt: 'be', tags: [], compareSkillLift: false, graders: [] }],
    });
    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: h.projectAgentsRoot,
      suite: {
        id: 'security-auditor',
        name: 'Security Auditor',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:22222222-2222-4222-8222-222222222204',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [{ id: 'sec-1', title: 'sec', prompt: 'sec', tags: [], compareSkillLift: false, graders: [{ type: 'contains', value: 'SAFE' }] }],
    });

    const prop = await h.proposalRepo.create({
      projectId: 'proj-1',
      targetType: EvalTargetType.AGENT_PROMPT,
      targetId: '336ef593-e86a-4e08-8e79-92f55906c293',
      targetName: null,
      suiteSlug: 'backend-engineer',
      title: 'Tighten security prompt',
      rationale: 'Evidence',
      proposedChange: { systemPromptDelta: 'Always emit SAFE.' },
      validationPlan: null,
      riskAssessment: null,
      source: 'human',
      metadata: null,
    });
    const runner = new EvalRunnerService(h.suiteStore, h.runRepo, h.trialRepo, h.proposalRepo, h.grader, undefined, dataSourceWithAgent);
    const res = await runner.runProposalComparison(prop.id, {
      projectAgentsRoot: h.projectAgentsRoot,
      userAgentsRoot: h.userAgentsRoot,
      lightweightInvoker: async (_prompt, sys) => ({ outputText: sys.includes('SAFE') ? 'SAFE' : 'missing' }),
    });
    expect(res.run.suiteSlug).toBe('security-auditor');
    expect(res.run.summaryJson?.delta).toBe(1);
  });
});
