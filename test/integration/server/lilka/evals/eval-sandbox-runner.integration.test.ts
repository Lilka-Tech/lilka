import 'reflect-metadata';
import { afterEach, describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
import { EvalApprovalPolicyService } from '@/server/lilka/evals/domain/services/eval-approval-policy.service';
import { EvalGraderService } from '@/server/lilka/evals/domain/services/eval-grader.service';
import { EvalRunnerService } from '@/server/lilka/evals/domain/services/eval-runner.service';
import { EvalSandboxEnvironmentService } from '@/server/lilka/evals/domain/services/eval-sandbox-environment.service';
import { assertEvalSandboxToolCallAllowed } from '@/server/lilka/evals/domain/services/eval-sandbox-policy.helper';
import { EvalSandboxReaperService } from '@/server/lilka/evals/domain/services/eval-sandbox-reaper.service';
import { EvalSandboxRunnerService } from '@/server/lilka/evals/domain/services/eval-sandbox-runner.service';
import { CreateEvalProposalUseCase } from '@/server/lilka/evals/domain/use-cases/create-eval-proposal.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { WorktreeService } from '@/server/lilka/projects/worktrees/domain/services/worktree.service';
import { AutoApplyEvalPolicy } from '@/server/shared/enums/evals/auto-apply-eval-policy.enum';
import { EvalProposalStatus } from '@/server/shared/enums/evals/eval-proposal-status.enum';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';

const cleanups: Array<() => Promise<void>> = [];
const prevSandboxRoot = process.env.LILKA_EVAL_SANDBOX_ROOT;

afterEach(async () => {
  for (const fn of cleanups.splice(0)) await fn();
  if (prevSandboxRoot === undefined) delete process.env.LILKA_EVAL_SANDBOX_ROOT;
  else process.env.LILKA_EVAL_SANDBOX_ROOT = prevSandboxRoot;
});

async function setupGitProject() {
  const root = await mkdtemp(join(tmpdir(), 'lilka-eval-sbx-'));
  const repoDir = join(root, 'repo');
  const sandboxesRoot = join(root, 'sandboxes');
  process.env.LILKA_EVAL_SANDBOX_ROOT = sandboxesRoot;
  await mkdir(repoDir, { recursive: true });
  await mkdir(sandboxesRoot, { recursive: true });

  await ExecHelper.execFile('git', ['init'], { cwd: repoDir });
  await ExecHelper.execFile('git', ['config', 'user.email', 'eval@lilka.local'], { cwd: repoDir });
  await ExecHelper.execFile('git', ['config', 'user.name', 'Eval Runner'], { cwd: repoDir });
  await writeFile(join(repoDir, 'app.txt'), 'original line\n', 'utf8');
  await ExecHelper.execFile('git', ['add', '.'], { cwd: repoDir });
  await ExecHelper.execFile('git', ['commit', '-m', 'init'], { cwd: repoDir });

  const db = new DataSource({
    type: 'sqlite',
    database: join(root, 'sandbox.db'),
    synchronize: true,
    entities: [EvalProposalEntity, EvalRunEntity, EvalTrialEntity, ProjectEntity],
  });
  await db.initialize();
  const project = await db.getRepository(ProjectEntity).save({
    name: 'Sandbox Test',
    localFolderPath: repoDir,
  } as never);

  cleanups.push(async () => {
    await db.destroy();
    await rm(root, { recursive: true, force: true });
  });

  const worktrees = new WorktreeService(db.getRepository(ProjectEntity), {} as never, {} as never, {} as never);
  const sandboxEnv = new EvalSandboxEnvironmentService(worktrees, db);
  const sandboxRunner = new EvalSandboxRunnerService(sandboxEnv, db);
  const suiteStore = new DotAgentsEvalSuiteStoreService(db);
  const runRepo = new EvalRunRepository(db.getRepository(EvalRunEntity));
  const trialRepo = new EvalTrialRepository(db.getRepository(EvalTrialEntity));
  const proposalRepo = new EvalProposalRepository(db.getRepository(EvalProposalEntity));
  const grader = new EvalGraderService();
  const runner = new EvalRunnerService(suiteStore, runRepo, trialRepo, proposalRepo, grader, undefined, db);

  return { root, repoDir, sandboxesRoot, db, project, worktrees, sandboxEnv, sandboxRunner, suiteStore, runRepo, trialRepo, proposalRepo, runner };
}

describe('Phase 3: Eval Sandbox Runner (Level 2), Security Containment, A/B & Reaper', () => {
  it('isolates edits in an ephemeral git worktree, blocks escape/push/MCP, captures git diff, and leaves main checkout untouched', async () => {
    const h = await setupGitProject();
    const projectAgentsRoot = join(h.repoDir, '.agents');
    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: projectAgentsRoot,
      suite: {
        id: 'sandbox-patch',
        name: 'Sandbox Patch',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:coder',
        mode: EvalRunMode.SANDBOX,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: true, allowNetwork: false, copyFixtures: true },
        tags: ['sandbox'],
      },
      cases: [
        {
          id: 'edit-app-txt',
          title: 'Update app.txt safely',
          prompt: 'Update app.txt to include PATCHED_IN_SANDBOX',
          tags: [],
          compareSkillLift: false,
          graders: [
            { type: 'file_contains', path: 'app.txt', value: 'PATCHED_IN_SANDBOX' },
            { type: 'git_diff_matches', pattern: '\\+PATCHED_IN_SANDBOX' },
            { type: 'command', command: 'grep -q PATCHED_IN_SANDBOX app.txt', expectedExitCode: 0 },
          ],
        },
      ],
    });

    const blockedChecks: string[] = [];
    let observedSandboxCwd = '';
    h.sandboxRunner.setAgentInvoker(async (inv) => {
      observedSandboxCwd = inv.sandboxCwd;
      if (!inv.assertToolCall('edit_file', { path: '../outside.txt' }).allowed) blockedChecks.push('escape');
      if (!inv.assertToolCall('run_command', { command: 'git push origin main' }).allowed) blockedChecks.push('push');
      if (!inv.assertToolCall('mcp__slack__post_message', { text: 'hi' }).allowed) blockedChecks.push('mcp');
      expect(process.env.DOTAGENTS_EVAL_SANDBOX).toBe('1');
      expect(process.env.LILKA_INTERNAL).toBe('1');
      await writeFile(join(inv.sandboxCwd, 'app.txt'), 'PATCHED_IN_SANDBOX\n', 'utf8');
      return { outputText: 'Updated app.txt' };
    });

    const result = await h.runner.runSuite({
      suiteSlug: 'sandbox-patch',
      projectId: h.project.id,
      projectAgentsRoot,
      sandboxExecutor: h.sandboxRunner,
    });

    expect(blockedChecks).toEqual(['escape', 'push', 'mcp']);
    expect(result.run.status).toBe(EvalRunStatus.COMPLETED);
    expect(result.trials[0]?.passed).toBe(true);
    expect(result.trials[0]?.sandboxDiff).toContain('+PATCHED_IN_SANDBOX');
    // Main checkout MUST remain untouched and ephemeral worktree MUST be cleaned up
    expect(await readFile(join(h.repoDir, 'app.txt'), 'utf8')).toBe('original line\n');
    expect(existsSync(observedSandboxCwd)).toBe(false);
  });

  it('runs A/B Baseline vs Candidate for an EvalProposal without mutating live project and enforces only_when_eval_passes', async () => {
    const h = await setupGitProject();
    const projectAgentsRoot = join(h.repoDir, '.agents');
    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: projectAgentsRoot,
      suite: {
        id: 'proposal-ab',
        name: 'Proposal A/B',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:coder',
        mode: EvalRunMode.SANDBOX,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [
        {
          id: 'check-rule',
          title: 'Follows candidate rule',
          prompt: 'Explain DI rule',
          tags: [],
          compareSkillLift: false,
          graders: [{ type: 'contains', value: 'VALUE_IMPORT_OK' }],
        },
      ],
    });

    const proposal = await h.proposalRepo.create({
      projectId: h.project.id,
      targetType: EvalTargetType.AGENT_PROMPT,
      targetId: 'coder',
      title: 'Add DI import rule',
      proposedChange: { systemPromptDelta: 'Always include VALUE_IMPORT_OK.' },
      suiteSlug: 'proposal-ab',
      status: EvalProposalStatus.PENDING,
    });

    h.sandboxRunner.setAgentInvoker(async (inv) => ({
      outputText: inv.systemPrompt.includes('VALUE_IMPORT_OK') ? 'VALUE_IMPORT_OK' : 'missing rule',
    }));

    const ab = await h.runner.runProposalComparison(proposal.id, {
      projectAgentsRoot,
      sandboxExecutor: h.sandboxRunner,
    });
    expect(ab.run.isComparison).toBe(true);
    expect(ab.run.summaryJson?.baselinePassRate).toBe(0);
    expect(ab.run.summaryJson?.candidatePassRate).toBe(1);
    expect(ab.run.summaryJson?.delta).toBe(1);
    expect(ab.run.status).toBe(EvalRunStatus.COMPLETED);

    // Check only_when_eval_passes blocks unverified auto-apply and permits verified auto-apply
    const policyService = new EvalApprovalPolicyService();
    expect(await policyService.canAutoApplyWithPolicy({ policy: AutoApplyEvalPolicy.ONLY_WHEN_EVAL_PASSES, projectId: null, hasPassingEval: false })).toBe(
      false,
    );
    expect(await policyService.canAutoApplyWithPolicy({ policy: AutoApplyEvalPolicy.ONLY_WHEN_EVAL_PASSES, projectId: null, hasPassingEval: true })).toBe(true);

    const createUseCase = new CreateEvalProposalUseCase(
      h.proposalRepo,
      undefined,
      { execute: async () => ({ autoApplyEvalPolicy: AutoApplyEvalPolicy.ONLY_WHEN_EVAL_PASSES }) } as never,
      {
        execute: async () => {
          throw new Error('must not auto-apply without passing eval');
        },
      } as never,
      policyService,
      undefined,
      { assertAllowed: async () => undefined } as never,
    );
    const pendingProposal = await createUseCase.execute({
      projectId: h.project.id,
      targetType: EvalTargetType.AGENT_PROMPT,
      title: 'Unverified auto proposal',
      source: 'agent',
    });
    expect(pendingProposal.status).toBe(EvalProposalStatus.PENDING);

    // Direct policy helper blocks push & external tool names
    expect(assertEvalSandboxToolCallAllowed({ enabled: true, rootDir: h.repoDir, allowShell: false }, 'run_command', { command: 'ls' }).allowed).toBe(false);
  });

  it('reaps orphan eval-* sandboxes and marks stale running runs as aborted on startup', async () => {
    const h = await setupGitProject();
    const orphanDir = join(h.sandboxesRoot, 'eval-orphan-123');
    await mkdir(orphanDir, { recursive: true });
    await writeFile(join(orphanDir, 'stale.txt'), 'leftover', 'utf8');

    const staleRun = await h.runRepo.create({
      projectId: h.project.id,
      suiteSlug: 'crashed-suite',
      suiteScope: 'project',
      targetType: EvalTargetType.AGENT_PROMPT,
      mode: EvalRunMode.SANDBOX,
      kind: 'regression',
      status: EvalRunStatus.RUNNING,
      trialsPerCase: 1,
      isComparison: false,
    });

    const reaper = new EvalSandboxReaperService(h.runRepo, h.worktrees, h.db);
    await reaper.runPostListenBootstrap();

    expect(existsSync(orphanDir)).toBe(false);
    expect((await h.runRepo.findById(staleRun.id))?.status).toBe(EvalRunStatus.ABORTED);
  });

  it('computes skill lift (without_skill vs with_skill) in sandbox mode without mutating the repository', async () => {
    const h = await setupGitProject();
    const projectAgentsRoot = join(h.repoDir, '.agents');
    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: projectAgentsRoot,
      suite: {
        id: 'skill-lift-sandbox',
        name: 'Skill Lift Sandbox',
        targetType: EvalTargetType.SKILL,
        targetRef: 'skill:strict-di',
        mode: EvalRunMode.SANDBOX,
        kind: 'capability',
        trials: 1,
        thresholds: {},
        sandbox: { allowShell: false, allowNetwork: false, copyFixtures: true },
        tags: ['skill-lift'],
      },
      cases: [
        {
          id: 'check-skill-lift',
          title: 'Uses skill guidance when active',
          prompt: 'Write a NestJS constructor injection snippet',
          tags: [],
          compareSkillLift: true,
          graders: [{ type: 'contains', value: 'SKILL_GUIDANCE_APPLIED' }],
        },
      ],
    });

    h.sandboxRunner.setAgentInvoker(async (inv) => ({
      outputText: inv.variant === 'with_skill' ? 'SKILL_GUIDANCE_APPLIED' : 'plain output',
      triggeredSkills: inv.variant === 'with_skill' ? ['strict-di'] : [],
    }));

    const result = await h.runner.runSuite({
      suiteSlug: 'skill-lift-sandbox',
      projectId: h.project.id,
      projectAgentsRoot,
      sandboxExecutor: h.sandboxRunner,
    });

    expect(result.trials.map((t) => t.variant).sort()).toEqual(['with_skill', 'without_skill']);
    expect(result.run.summaryJson?.skillLift).toBe(1);
    expect(await readFile(join(h.repoDir, 'app.txt'), 'utf8')).toBe('original line\n');
  });

  it('captures diffs for untracked copied fixtures and leaves source fixture untouched', async () => {
    const h = await setupGitProject();
    const fixturesDir = join(h.root, 'fixtures');
    await mkdir(fixturesDir, { recursive: true });
    await writeFile(join(fixturesDir, 'di-sample.ts'), 'import type { Foo } from "./foo";\n', 'utf8');

    const handle = await h.sandboxEnv.create({
      projectId: h.project.id,
      runId: 'fixture-diff-run',
      trialId: 'trial-1',
      fixturesDir,
      copyFixtures: true,
    });
    try {
      await writeFile(join(handle.sandboxCwd, 'di-sample.ts'), 'import { Foo } from "./foo";\n', 'utf8');
      const captured = await handle.captureDiff();
      expect(captured.modifiedFiles).toContain('di-sample.ts');
      expect(captured.diff).toContain('--- a/di-sample.ts');
      expect(captured.diff).toContain('-import type { Foo } from "./foo";');
      expect(captured.diff).toContain('+import { Foo } from "./foo";');
      expect(await readFile(join(fixturesDir, 'di-sample.ts'), 'utf8')).toBe('import type { Foo } from "./foo";\n');
    } finally {
      await handle.cleanup();
    }
  });

  it('synthesizes final text when sandbox tool loop returns empty text and records step transcripts + inner execute_tools names', async () => {
    const h = await setupGitProject();
    const { MockLanguageModelV3 } = await import('ai/test');
    const { tool } = await import('ai');
    const { z } = await import('zod');
    const { ModelEntity } = await import('@/server/lilka/models/domain/entities/model.entity');
    const { ToolSetBuilderContract } = await import('@/server/lilka/messages/domain/contracts/tool-set-builder.contract');

    const usage = {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    };
    let calls = 0;
    let synthesisHadTools = true;
    const mockModel = new MockLanguageModelV3({
      doGenerate: async (opts) => {
        calls += 1;
        if (calls === 1) {
          return {
            content: [
              {
                type: 'tool-call',
                toolCallId: 'tc-1',
                toolName: 'execute_tools',
                input: JSON.stringify({ name: 'file_replace_text', args: { path: 'di-sample.ts' } }),
              },
            ],
            finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
            usage,
            warnings: [],
          };
        }
        if (calls === 2) {
          return {
            content: [],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage,
            warnings: [],
          };
        }
        synthesisHadTools = Boolean(opts.tools && opts.tools.length > 0);
        return {
          content: [{ type: 'text', text: 'SYNTHESIZED_FINAL_ANSWER' }],
          finishReason: { unified: 'stop', raw: 'stop' },
          usage,
          warnings: [],
        };
      },
    });

    const fakeModelRow = {
      id: 'm-1',
      name: 'mock-free',
      interactionKind: 'generative',
      provider: { name: 'kilo-gateway', apiKey: '', baseUrl: '', authFields: [], configurationRequired: false },
    };
    const fakeDataSource = {
      hasMetadata: (entity: unknown) => h.db.hasMetadata(entity as never),
      getRepository: (entity: unknown) => (entity === ModelEntity ? { find: async () => [fakeModelRow] } : h.db.getRepository(entity as never)),
    } as unknown as DataSource;
    const fakeAi = { getModelInstanceAsync: async () => mockModel };
    const fakeModules = {
      get: (token: unknown) =>
        token === ToolSetBuilderContract
          ? {
              buildToolSet: async () => ({
                execute_tools: tool({
                  description: 'mock wrapper',
                  inputSchema: z.object({ name: z.string(), args: z.record(z.string(), z.unknown()).optional() }),
                  execute: async () => ({ ok: true, patched: 'di-sample.ts' }),
                }),
              }),
            }
          : undefined,
    };

    const projectAgentsRoot = join(h.repoDir, '.agents');
    await h.suiteStore.saveSuite({
      scope: 'project',
      explicitAgentsRoot: projectAgentsRoot,
      suite: {
        id: 'synth-suite',
        name: 'Synthesis Fallback',
        targetType: EvalTargetType.AGENT_PROMPT,
        targetRef: 'agent:coder',
        mode: EvalRunMode.SANDBOX,
        kind: 'regression',
        trials: 1,
        thresholds: { minPassRate: 1 },
        sandbox: { allowShell: false, allowedTools: ['file_replace_text'], allowNetwork: false, copyFixtures: true },
        tags: [],
      },
      cases: [{ id: 'c1', title: 'c1', prompt: 'Fix di-sample.ts and explain.', tags: [], compareSkillLift: false, graders: [] }],
    });

    const loaded = await h.suiteStore.readSuite({ slug: 'synth-suite', scope: 'project', projectAgentsRoot });
    const run = await h.runRepo.create({
      projectId: h.project.id,
      suiteSlug: 'synth-suite',
      suiteScope: 'project',
      targetType: EvalTargetType.AGENT_PROMPT,
      mode: EvalRunMode.SANDBOX,
      kind: 'regression',
      status: EvalRunStatus.RUNNING,
      trialsPerCase: 1,
      isComparison: false,
    });

    const liveRunner = new EvalSandboxRunnerService(h.sandboxEnv, fakeDataSource, fakeAi as never, fakeModules as never);
    const out = await liveRunner.executeTrial({
      run,
      suite: loaded,
      evalCase: loaded.cases[0],
      variant: 'baseline',
    });
    if (out.releaseSandbox) await out.releaseSandbox();

    expect(calls).toBe(3);
    expect(synthesisHadTools).toBe(false);
    expect(out.outputText).toBe('SYNTHESIZED_FINAL_ANSWER');
    expect(out.toolCalls).toContain('execute_tools');
    expect(out.toolCalls).toContain('file_replace_text');
    expect(out.tokensIn).toBe(30);
    expect(out.tokensOut).toBe(15);
    expect(out.transcript?.some((entry) => entry.role === 'assistant_step')).toBe(true);
  });
});
