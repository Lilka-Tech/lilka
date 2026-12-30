import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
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
import { EvalTriggerDispatchAdapter } from '@/server/lilka/evals/outbound/adapters/eval-trigger-dispatch.adapter';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { DotAgentsTriggerPackLoaderService } from '@/server/lilka/triggers/application/services/dotagents-trigger-pack-loader.service';
import { EvalTriggerDispatchRegistry } from '@/server/lilka/triggers/domain/contracts/eval-trigger-dispatch.contract';
import { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import { TriggerRepository } from '@/server/lilka/triggers/domain/repositories/trigger.repository';
import { TriggerScopePolicyService } from '@/server/lilka/triggers/domain/services/trigger-scope-policy.service';
import { FireAgencyTaskCompleteTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-agency-task-complete-trigger.use-case';
import { FireCronTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-cron-trigger.use-case';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { FireFileWatchTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-file-watch-trigger.use-case';
import { FireIdleTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-idle-trigger.use-case';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const fn of cleanups.splice(0)) await fn();
});

const silentLogger = {
  info: () => undefined,
  debug: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as never;

describe('Phase 4: Trigger Packs, Native eval Target & eval-run-failed', () => {
  it('installs lilka-evals, syncs runtime rows, dispatches eval target across all 4 trigger types without creating agent tasks, and chains eval-run-failed', async () => {
    const root = await mkdtemp(join(tmpdir(), 'lilka-phase4-'));
    const projectDir = join(root, 'proj');
    const userAgentsRoot = join(root, 'user-agents');
    const projectAgentsRoot = join(projectDir, '.agents');
    await mkdir(projectAgentsRoot, { recursive: true });
    await mkdir(userAgentsRoot, { recursive: true });

    const db = new DataSource({
      type: 'sqlite',
      database: join(root, 'phase4.db'),
      synchronize: true,
      entities: [TriggerEntity, ProjectEntity, EvalProposalEntity, EvalRunEntity, EvalTrialEntity],
    });
    await db.initialize();
    cleanups.push(async () => {
      await db.destroy();
      await rm(root, { recursive: true, force: true });
    });

    const project = await db.getRepository(ProjectEntity).save({ name: 'Phase 4', localFolderPath: projectDir } as never);
    const agency = { id: '11111111-1111-4111-8111-111111111111', name: 'Delivery', projectId: project.id };
    await db.getRepository(ProjectEntity).update(project.id, { linkedAgencyIds: [agency.id] } as never);

    const suiteStore = new DotAgentsEvalSuiteStoreService(db);
    await suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: projectAgentsRoot,
      suite: {
        id: 'reg-check',
        name: 'Regression Check',
        targetType: EvalTargetType.SKILL,
        targetRef: 'skill:reg-check',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [
        {
          id: 'c1',
          title: 'Trigger match',
          prompt: 'Run reg-check',
          tags: [],
          compareSkillLift: false,
          triggerTests: { shouldTrigger: ['please use reg-check'], shouldNotTrigger: ['unrelated prompt'] },
          graders: [{ type: 'skill_triggered', skillSlug: 'reg-check' }],
        },
      ],
    });

    const runRepo = new EvalRunRepository(db.getRepository(EvalRunEntity));
    const trialRepo = new EvalTrialRepository(db.getRepository(EvalTrialEntity));
    const proposalRepo = new EvalProposalRepository(db.getRepository(EvalProposalEntity));
    const grader = new EvalGraderService();

    const notified: string[] = [];
    const createdTasks: string[] = [];
    const taskExecution = {
      createAgencyTask: async (agencyId: string) => {
        createdTasks.push(`agency:${agencyId}`);
        return [{ id: `task-${createdTasks.length}` }, null] as never;
      },
      createAgentTask: async (agentId: string) => {
        createdTasks.push(`agent:${agentId}`);
        return [{ id: `task-${createdTasks.length}` }, null] as never;
      },
      executeSafely: () => undefined,
    } as never;

    const triggerRepo = new TriggerRepository(silentLogger, db.getRepository(TriggerEntity));
    const scopePolicy = new TriggerScopePolicyService(
      db.getRepository(ProjectEntity),
      { findOne: async ({ where }: { where?: { id?: string } }) => (where?.id === agency.id ? agency : null) } as never,
      {} as never,
      {} as never,
    );
    const runtimeNotifier = {
      notifyCreated: (t: TriggerEntity) => notified.push(`create:${t.packTriggerSlug}`),
      notifyUpdated: (t: TriggerEntity) => notified.push(`update:${t.packTriggerSlug}`),
      notifyDeleted: (t: TriggerEntity) => notified.push(`delete:${t.packTriggerSlug}`),
    } as never;

    const packLoader = new DotAgentsTriggerPackLoaderService(triggerRepo, runtimeNotifier, db);
    await packLoader.installOfficialTriggerPack({
      packSlug: 'lilka-evals',
      scope: 'project',
      projectId: project.id,
      projectAgentsRoot,
      userAgentsRoot,
    });

    const rows = await triggerRepo.findAllByProject(project.id);
    expect(rows).toHaveLength(4);
    expect(notified.length).toBeGreaterThanOrEqual(4);

    const dispatchedTriggers: string[] = [];
    const signalsStub = {
      listCombinedSignals: async () => {
        dispatchedTriggers.push('consolidate_signals');
        return [];
      },
    } as never;

    const runner = new EvalRunnerService(suiteStore, runRepo, trialRepo, proposalRepo, grader, undefined, db);
    const realDispatcher = new EvalTriggerDispatchAdapter(suiteStore, runner, signalsStub);
    const countingDispatcher = new EvalTriggerDispatchRegistry();
    countingDispatcher.register({
      dispatch: async (input: Parameters<EvalTriggerDispatchAdapter['dispatch']>[0]) => {
        dispatchedTriggers.push(`${input.trigger.type}:${input.trigger.evalAction}`);
        return realDispatcher.dispatch(input);
      },
    });
    const moduleRefStub = {
      get: (token: unknown) => {
        if (token === FireEventTriggerUseCase) return fireEvent;
        return undefined;
      },
    } as never;

    const runnerWithEvents = new EvalRunnerService(suiteStore, runRepo, trialRepo, proposalRepo, grader, undefined, db, undefined, undefined, moduleRefStub);
    const fireEvent = new FireEventTriggerUseCase(
      silentLogger,
      triggerRepo,
      taskExecution,
      scopePolicy,
      { execute: async (_ctx: unknown, fn: () => Promise<void>) => fn() } as never,
      countingDispatcher,
    );

    const fireFileWatch = new FireFileWatchTriggerUseCase(silentLogger, triggerRepo, taskExecution, scopePolicy, countingDispatcher);
    const fireCron = new FireCronTriggerUseCase(
      silentLogger,
      triggerRepo,
      taskExecution,
      {} as never,
      {} as never,
      moduleRefStub,
      scopePolicy,
      undefined,
      undefined,
      undefined,
      countingDispatcher,
    );
    const reregisteredIdle: string[] = [];
    const fireIdle = new FireIdleTriggerUseCase(
      silentLogger,
      triggerRepo,
      taskExecution,
      { register: (id: string) => reregisteredIdle.push(id) } as never,
      moduleRefStub,
      scopePolicy,
      undefined,
      countingDispatcher,
    );
    const fireAgencyComplete = new FireAgencyTaskCompleteTriggerUseCase(silentLogger, triggerRepo, taskExecution, scopePolicy, countingDispatcher);

    const fileWatchRow = rows.find((r) => r.packTriggerSlug === 'on-harness-change')!;
    const cronRow = rows.find((r) => r.packTriggerSlug === 'nightly-regression')!;
    const idleRow = rows.find((r) => r.packTriggerSlug === 'idle-signal-consolidation')!;

    await fireFileWatch.handle({ subscriberId: fileWatchRow.id, filePath: join(projectDir, '.agents/skills/reg-check/SKILL.md'), event: 'change' });
    await fireCron.handle({ subscriberId: cronRow.id, cronExpression: '0 3 * * *' });
    await fireIdle.handle({ subscriberId: idleRow.id });
    await fireAgencyComplete.execute(project.id, agency.id, 'Line finished');

    expect(createdTasks).toEqual([]);
    expect(dispatchedTriggers).toContain('file-watch:run_suite');
    expect(dispatchedTriggers).toContain('cron:run_regression_suites');
    expect(dispatchedTriggers).toContain('idle:consolidate_signals');
    expect(dispatchedTriggers).toContain('consolidate_signals');
    expect(dispatchedTriggers).toContain('agency-task-complete:run_suite');
    expect(reregisteredIdle).toEqual([idleRow.id]);

    // Chain eval-run-failed when a regression suite fails threshold
    await triggerRepo.create({
      projectId: project.id,
      type: TriggerType.EVAL_RUN_FAILED,
      name: 'Notify on eval failure',
      agencyId: agency.id,
      isActive: true,
    });
    await suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: projectAgentsRoot,
      suite: {
        id: 'reg-fail',
        name: 'Failing Regression',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:coder',
        mode: EvalRunMode.LIGHTWEIGHT,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [
        {
          id: 'fail-case',
          title: 'Always fails',
          prompt: 'Say hello',
          tags: [],
          compareSkillLift: false,
          graders: [{ type: 'contains', value: 'EXPECTED_TOKEN_MISSING' }],
        },
      ],
    });
    const failedRun = await runnerWithEvents.runSuite({
      suiteSlug: 'reg-fail',
      projectId: project.id,
      projectAgentsRoot,
      lightweightInvoker: async () => ({ outputText: 'wrong response' }),
    });
    expect(failedRun.run.summaryJson?.thresholdPassed).toBe(false);
    expect(createdTasks).toEqual([`agency:${agency.id}`]);
  });
});
