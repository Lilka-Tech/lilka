import { dirname } from 'node:path';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgencyEntity } from '@/server/lilka/agencies/domain/entities/agency.entity';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { toDotAgentsSlug } from '@/server/shared/dotagents';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { EvalProposalEntity } from '../entities/eval-proposal.entity';
import type { EvalRunEntity } from '../entities/eval-run.entity';
import type { EvalTrialEntity } from '../entities/eval-trial.entity';
import type { EvalCaseDefinition, EvalHumanOverride, EvalTrialVariant, LoadedEvalSuite } from '../eval-suite.types';
import { EvalProposalRepository } from '../repositories/eval-proposal.repository';
import { EvalRunRepository } from '../repositories/eval-run.repository';
import { EvalTrialRepository } from '../repositories/eval-trial.repository';
import { DotAgentsEvalSuiteStoreService } from './dotagents-eval-suite-store.service';
import { EvalGraderService, type EvalJudgeRunner } from './eval-grader.service';
import { executeHookEvalTrial, executeToolEvalTrial, readHookOrToolSource } from './eval-hook-tool-executor.helper';
import { summarizeEvalRun } from './eval-metrics.helper';
import { invokeEvalLanguageModel } from './eval-model-resolver.helper';
import { MemoryEngineIsolatedEvaluatorService } from './memory-engine-isolated-evaluator.service';

export interface EvalExecutionOutput {
  readonly outputText: string;
  readonly toolCalls?: string[];
  readonly triggeredSkills?: string[];
  readonly transcript?: Array<Record<string, unknown>>;
  readonly sandboxCwd?: string | null;
  readonly sandboxDiff?: string | null;
  readonly traceId?: string | null;
  readonly tokensIn?: number;
  readonly tokensOut?: number;
  readonly costUsd?: number;
  readonly releaseSandbox?: () => Promise<void>;
}

export const EVAL_SANDBOX_EXECUTOR = Symbol('EvalSandboxExecutor');

export interface EvalSandboxExecutorHook {
  executeTrial(input: {
    run: EvalRunEntity;
    suite: LoadedEvalSuite;
    evalCase: EvalCaseDefinition;
    variant: EvalTrialVariant;
    proposalChange?: Record<string, unknown> | null;
    signal?: AbortSignal;
  }): Promise<EvalExecutionOutput>;
}

export interface EvalRunFailedNotifier {
  onRegressionFailed(run: EvalRunEntity): Promise<void>;
}

async function withInternalEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prevLilka = process.env.LILKA_INTERNAL;
  const prevDotAgents = process.env.DOTAGENTS_INTERNAL;
  process.env.LILKA_INTERNAL = '1';
  process.env.DOTAGENTS_INTERNAL = '1';
  try {
    return await fn();
  } finally {
    if (prevLilka === undefined) delete process.env.LILKA_INTERNAL;
    else process.env.LILKA_INTERNAL = prevLilka;
    if (prevDotAgents === undefined) delete process.env.DOTAGENTS_INTERNAL;
    else process.env.DOTAGENTS_INTERNAL = prevDotAgents;
  }
}

function estimateTokenCost(tokensIn: number, tokensOut: number): number {
  return Math.round((tokensIn * 0.000002 + tokensOut * 0.000006) * 10_000) / 10_000;
}

function parseJudgeVerdict(text: string): { passed: boolean; reason: string } {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*\r?\n([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced?.[1]?.trim() || trimmed;
  try {
    const parsed = JSON.parse(candidate) as { passed?: unknown; reason?: unknown };
    if (typeof parsed.passed === 'boolean') {
      return {
        passed: parsed.passed,
        reason: typeof parsed.reason === 'string' && parsed.reason.trim() ? parsed.reason.trim() : parsed.passed ? 'Pass' : 'Fail',
      };
    }
  } catch {
    // fallback to line prefix check
  }
  const pass = /^(?:PASS|YES|TRUE)\b/i.test(trimmed);
  return { passed: pass, reason: trimmed.slice(0, 240) || (pass ? 'Pass' : 'Fail') };
}

@Injectable()
export class EvalRunnerService {
  constructor(
    private readonly suiteStore: DotAgentsEvalSuiteStoreService,
    private readonly runRepo: EvalRunRepository,
    private readonly trialRepo: EvalTrialRepository,
    private readonly proposalRepo: EvalProposalRepository,
    private readonly graderService: EvalGraderService,
    @Optional() private readonly ai?: AiPort,
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
    @Optional() private readonly memoryEngineEvaluator?: MemoryEngineIsolatedEvaluatorService,
    @Optional() private readonly memoryEngineStore?: MemoryEngineStoreService,
    @Optional() private readonly modules?: ModuleRef,
  ) {}

  async runSuite(input: {
    suiteSlug: string;
    scope?: 'project' | 'user';
    projectId?: string | null;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
    proposalId?: string | null;
    proposalChange?: Record<string, unknown> | null;
    modeOverride?: EvalRunMode;
    triggeredBy?: string;
    signal?: AbortSignal;
    sandboxExecutor?: EvalSandboxExecutorHook;
    failedNotifier?: EvalRunFailedNotifier;
    lightweightInvoker?: (prompt: string, systemPrompt: string, judgeModel?: string, signal?: AbortSignal) => Promise<EvalExecutionOutput>;
  }): Promise<{ run: EvalRunEntity; trials: EvalTrialEntity[] }> {
    const loaded = await this.suiteStore.readSuite({
      slug: input.suiteSlug,
      scope: input.scope,
      projectId: input.projectId,
      projectAgentsRoot: input.projectAgentsRoot,
      userAgentsRoot: input.userAgentsRoot,
    });
    const mode = input.modeOverride ?? loaded.suite.mode;
    const isComparison = Boolean(input.proposalChange);
    const run = await this.runRepo.create({
      projectId: input.projectId ?? null,
      suiteSlug: loaded.slug,
      suiteScope: loaded.scope,
      targetType: loaded.suite.targetType,
      targetId: this.extractTargetId(loaded.suite.targetRef),
      proposalId: input.proposalId ?? null,
      mode,
      kind: loaded.suite.kind,
      status: EvalRunStatus.RUNNING,
      trialsPerCase: loaded.suite.trials,
      isComparison,
      triggeredBy: input.triggeredBy ?? 'manual',
      startedAt: new Date(),
    });

    const trials: EvalTrialEntity[] = [];
    const maxCostUsd = loaded.suite.thresholds.maxCostUsd;
    const timeoutMs = loaded.suite.thresholds.timeoutMs ?? 120_000;
    let totalTokensIn = 0;
    let totalTokensOut = 0;
    let totalCostUsd = 0;
    const startedAt = Date.now();

    try {
      await withInternalEnv(async () => {
        if (loaded.suite.targetType === EvalTargetType.MEMORY_ENGINE) {
          const memoryTrial = await this.executeMemoryEngineSuite(run, loaded, input.signal);
          trials.push(memoryTrial);
          totalTokensIn += memoryTrial.tokensIn;
          totalTokensOut += memoryTrial.tokensOut;
          totalCostUsd += memoryTrial.costUsd;
          return;
        }

        const judgeRunner = this.buildJudgeRunner(input.lightweightInvoker);
        for (const evalCase of loaded.cases) {
          const variants: EvalTrialVariant[] = isComparison
            ? ['baseline', 'candidate']
            : evalCase.compareSkillLift && loaded.suite.targetType === EvalTargetType.SKILL
              ? ['without_skill', 'with_skill']
              : ['baseline'];

          for (const variant of variants) {
            for (let trialIndex = 0; trialIndex < loaded.suite.trials; trialIndex += 1) {
              if (input.signal?.aborted) throw new Error('Eval run aborted');
              if (maxCostUsd !== undefined && totalCostUsd >= maxCostUsd) {
                throw new Error(`Eval run cost circuit breaker reached (${totalCostUsd} >= ${maxCostUsd})`);
              }

              const trialDeadline = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(input.signal ? [input.signal] : [])]);

              const trialStart = Date.now();
              const trial = await this.trialRepo.create({
                runId: run.id,
                caseId: evalCase.id,
                variant,
                trialIndex,
                status: EvalRunStatus.RUNNING,
              });

              let releaseSandbox: (() => Promise<void>) | undefined;
              try {
                const execOutput = await this.executeSingleTrial({
                  run,
                  suite: loaded,
                  evalCase,
                  variant,
                  mode,
                  proposalChange: variant === 'candidate' ? input.proposalChange : null,
                  projectAgentsRoot: input.projectAgentsRoot,
                  userAgentsRoot: input.userAgentsRoot,
                  signal: trialDeadline,
                  sandboxExecutor: input.sandboxExecutor,
                  lightweightInvoker: input.lightweightInvoker,
                });
                releaseSandbox = execOutput.releaseSandbox;

                const graderResults = await this.graderService.gradeAll(evalCase.graders, {
                  prompt: evalCase.prompt,
                  outputText: execOutput.outputText,
                  toolCalls: execOutput.toolCalls,
                  triggeredSkills: execOutput.triggeredSkills,
                  sandboxCwd: execOutput.sandboxCwd,
                  sandboxDiff: execOutput.sandboxDiff,
                  judgeModel: loaded.suite.judgeModel,
                  signal: trialDeadline,
                  judgeRunner,
                });

                const { passed, score } = this.graderService.applyHumanOverride(graderResults, null);
                const tokensIn = execOutput.tokensIn ?? 0;
                const tokensOut = execOutput.tokensOut ?? 0;
                const costUsd = execOutput.costUsd ?? estimateTokenCost(tokensIn, tokensOut);
                totalTokensIn += tokensIn;
                totalTokensOut += tokensOut;
                totalCostUsd += costUsd;

                const updatedTrial = await this.trialRepo.update(trial.id, {
                  status: EvalRunStatus.COMPLETED,
                  passed,
                  score,
                  graderResultsJson: graderResults,
                  outputText: execOutput.outputText,
                  transcriptJson: execOutput.transcript ?? null,
                  sandboxDiff: execOutput.sandboxDiff ?? null,
                  traceId: execOutput.traceId ?? null,
                  tokensIn,
                  tokensOut,
                  costUsd,
                  durationMs: Date.now() - trialStart,
                });
                if (updatedTrial) trials.push(updatedTrial);
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                const updatedTrial = await this.trialRepo.update(trial.id, {
                  status: EvalRunStatus.FAILED,
                  passed: false,
                  score: 0,
                  error: message,
                  durationMs: Date.now() - trialStart,
                });
                if (updatedTrial) trials.push(updatedTrial);
              } finally {
                if (releaseSandbox) await releaseSandbox().catch(() => undefined);
              }
            }
          }
        }
      });

      const summary = summarizeEvalRun(trials, {
        trialsPerCase: loaded.suite.trials,
        thresholds: loaded.suite.thresholds,
        isComparison,
      });

      const finalStatus = summary.thresholdPassed ? EvalRunStatus.COMPLETED : EvalRunStatus.FAILED;
      const updatedRun = await this.runRepo.update(run.id, {
        status: finalStatus,
        summaryJson: summary,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        costUsd: Math.round(totalCostUsd * 10_000) / 10_000,
        durationMs: Date.now() - startedAt,
        finishedAt: new Date(),
      });
      const resolvedRun = updatedRun ?? run;

      if (input.proposalId) {
        await this.proposalRepo.attachEvalRun(input.proposalId, resolvedRun.id, loaded.slug);
      }

      if (resolvedRun.kind === 'regression' && !summary.thresholdPassed) {
        if (input.failedNotifier) {
          await input.failedNotifier.onRegressionFailed(resolvedRun).catch(() => undefined);
        }
        await this.emitRegressionFailedEvent(resolvedRun);
      }

      return { run: resolvedRun, trials };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const aborted = /abort|cost circuit breaker/i.test(message);
      const summary = summarizeEvalRun(trials, {
        trialsPerCase: loaded.suite.trials,
        thresholds: loaded.suite.thresholds,
        isComparison,
      });
      const failedRun = await this.runRepo.update(run.id, {
        status: aborted ? EvalRunStatus.ABORTED : EvalRunStatus.FAILED,
        summaryJson: { ...summary, thresholdPassed: false },
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        costUsd: Math.round(totalCostUsd * 10_000) / 10_000,
        durationMs: Date.now() - startedAt,
        error: message,
        finishedAt: new Date(),
      });
      return { run: failedRun ?? run, trials };
    }
  }

  async runProposalComparison(
    proposalId: string,
    options?: {
      suiteSlug?: string;
      modeOverride?: EvalRunMode;
      projectAgentsRoot?: string;
      userAgentsRoot?: string;
      sandboxExecutor?: EvalSandboxExecutorHook;
      lightweightInvoker?: (prompt: string, systemPrompt: string, judgeModel?: string, signal?: AbortSignal) => Promise<EvalExecutionOutput>;
    },
  ): Promise<{ run: EvalRunEntity; trials: EvalTrialEntity[] }> {
    const proposal = await this.proposalRepo.findById(proposalId);
    if (!proposal) throw new NotFoundException(`Eval proposal ${proposalId} not found`);
    let suiteSlug = options?.suiteSlug;
    if (!suiteSlug) {
      const suites = await this.suiteStore.listSuites({
        projectId: proposal.projectId,
        projectAgentsRoot: options?.projectAgentsRoot,
        userAgentsRoot: options?.userAgentsRoot,
      });
      const matchSlugs = await this.resolveProposalMatchSlugs(proposal);
      const byType = suites.filter((suite) => suite.suite.targetType === proposal.targetType);
      const exactMatch = byType.find((suite) => {
        const ref = suite.suite.targetRef.toLowerCase();
        const idMatch = proposal.targetId && (ref.endsWith(`:${proposal.targetId.toLowerCase()}`) || ref === proposal.targetId.toLowerCase());
        const slugMatch = matchSlugs.some(
          (slug) => suite.slug === slug || ref.endsWith(`/${slug}`) || ref.endsWith(`:${slug}`) || toDotAgentsSlug(ref, 80, '').endsWith(slug),
        );
        return Boolean(idMatch || slugMatch);
      });
      const linkedValid = proposal.suiteSlug && suites.some((suite) => suite.slug === proposal.suiteSlug) ? proposal.suiteSlug : undefined;
      suiteSlug = exactMatch?.slug ?? linkedValid ?? byType[0]?.slug;
    }
    if (!suiteSlug) {
      throw new BadRequestException(`No eval suite linked or matching proposal ${proposalId}`);
    }
    return this.runSuite({
      suiteSlug,
      projectId: proposal.projectId,
      projectAgentsRoot: options?.projectAgentsRoot,
      userAgentsRoot: options?.userAgentsRoot,
      proposalId: proposal.id,
      proposalChange: proposal.proposedChange ?? {},
      modeOverride: options?.modeOverride,
      triggeredBy: `proposal:${proposal.id}`,
      sandboxExecutor: options?.sandboxExecutor,
      lightweightInvoker: options?.lightweightInvoker,
    });
  }

  async overrideTrialGrade(
    trialId: string,
    input: { passed: boolean; note?: string | null; reviewerPrincipalId?: string | null },
  ): Promise<{ trial: EvalTrialEntity; run: EvalRunEntity }> {
    const trial = await this.trialRepo.findById(trialId);
    if (!trial) throw new NotFoundException(`Eval trial ${trialId} not found`);
    const override: EvalHumanOverride = {
      passed: input.passed,
      note: input.note?.trim() || null,
      reviewerPrincipalId: input.reviewerPrincipalId ?? null,
      updatedAt: new Date().toISOString(),
    };
    const updatedTrial = await this.trialRepo.update(trial.id, {
      humanOverrideJson: override,
      passed: override.passed,
      score: override.passed ? 1 : 0,
    });
    if (!updatedTrial) throw new NotFoundException(`Eval trial ${trialId} not found after update`);

    const run = await this.runRepo.findById(trial.runId);
    if (!run) throw new NotFoundException(`Eval run ${trial.runId} not found`);
    const allTrials = await this.trialRepo.findByRunId(run.id);
    const loaded = await this.suiteStore.readSuite({ slug: run.suiteSlug, scope: run.suiteScope, projectId: run.projectId }).catch(() => null);
    const summary = summarizeEvalRun(allTrials, {
      trialsPerCase: run.trialsPerCase,
      thresholds: loaded?.suite.thresholds,
      isComparison: run.isComparison,
    });
    const updatedRun = await this.runRepo.update(run.id, {
      summaryJson: summary,
      status: summary.thresholdPassed ? EvalRunStatus.COMPLETED : EvalRunStatus.FAILED,
    });
    return { trial: updatedTrial, run: updatedRun ?? run };
  }

  private async executeSingleTrial(input: {
    run: EvalRunEntity;
    suite: LoadedEvalSuite;
    evalCase: EvalCaseDefinition;
    variant: EvalTrialVariant;
    mode: EvalRunMode;
    proposalChange?: Record<string, unknown> | null;
    projectAgentsRoot?: string;
    userAgentsRoot?: string;
    signal?: AbortSignal;
    sandboxExecutor?: EvalSandboxExecutorHook;
    lightweightInvoker?: (prompt: string, systemPrompt: string, judgeModel?: string, signal?: AbortSignal) => Promise<EvalExecutionOutput>;
  }): Promise<EvalExecutionOutput> {
    if (input.mode === EvalRunMode.SANDBOX) {
      const executor = input.sandboxExecutor ?? this.resolveDefaultSandboxExecutor();
      if (!executor) {
        throw new BadRequestException('Sandbox executor is unavailable for sandbox-mode eval suites');
      }
      return executor.executeTrial({
        run: input.run,
        suite: input.suite,
        evalCase: input.evalCase,
        variant: input.variant,
        proposalChange: input.proposalChange,
        signal: input.signal,
      });
    }

    if (input.evalCase.triggerTests && input.suite.suite.targetType === EvalTargetType.SKILL) {
      return this.executeSkillTriggerEval(input.suite, input.evalCase);
    }

    const setup = input.evalCase.setup;
    if (input.suite.suite.targetType === EvalTargetType.HOOK && setup && (setup.event !== undefined || setup.toolInput !== undefined)) {
      const projectRoot = await this.resolveProjectRoot(input.run.projectId, input.projectAgentsRoot);
      return executeHookEvalTrial({
        suite: input.suite,
        evalCase: input.evalCase,
        variant: input.variant,
        proposalChange: input.proposalChange,
        projectId: input.run.projectId,
        projectRoot,
        projectAgentsRoot: input.projectAgentsRoot,
        userAgentsRoot: input.userAgentsRoot,
        signal: input.signal,
      });
    }

    if (input.suite.suite.targetType === EvalTargetType.TOOL && setup && setup.toolInput !== undefined) {
      const projectRoot = await this.resolveProjectRoot(input.run.projectId, input.projectAgentsRoot);
      return executeToolEvalTrial({
        suite: input.suite,
        evalCase: input.evalCase,
        variant: input.variant,
        proposalChange: input.proposalChange,
        projectId: input.run.projectId,
        projectRoot,
        projectAgentsRoot: input.projectAgentsRoot,
        userAgentsRoot: input.userAgentsRoot,
        signal: input.signal,
      });
    }

    const systemPrompt = await this.buildLightweightSystemPrompt(input.suite, input.variant, input.proposalChange, input.run.projectId, {
      projectAgentsRoot: input.projectAgentsRoot,
      userAgentsRoot: input.userAgentsRoot,
    });
    if (input.lightweightInvoker) {
      return input.lightweightInvoker(input.evalCase.prompt, systemPrompt, input.suite.suite.judgeModel, input.signal);
    }

    return this.invokeModelDirectly(systemPrompt, input.evalCase.prompt, input.signal, input.suite.suite.judgeModel);
  }

  private async executeSkillTriggerEval(loaded: LoadedEvalSuite, evalCase: EvalCaseDefinition): Promise<EvalExecutionOutput> {
    const slug = this.extractTargetId(loaded.suite.targetRef) ?? loaded.suite.targetRef;
    const skill = await this.findSkillByRefOrSlug(slug, loaded.slug);

    const corpus = `${skill?.name ?? slug} ${skill?.description ?? ''}`.toLowerCase();
    const keywords = new Set(
      corpus
        .replace(/[^a-z0-9\s_-]+/g, ' ')
        .split(/\s+/)
        .filter((word) => word.length >= 4),
    );
    const matches = (prompt: string): boolean => {
      const normalized = prompt.toLowerCase();
      if (normalized.includes(slug.toLowerCase())) return true;
      let hits = 0;
      for (const kw of keywords) {
        if (normalized.includes(kw)) hits += 1;
      }
      return hits >= Math.min(2, Math.max(1, keywords.size));
    };

    const tests = evalCase.triggerTests!;
    const falseNegatives = tests.shouldTrigger.filter((prompt) => !matches(prompt));
    const falsePositives = tests.shouldNotTrigger.filter((prompt) => matches(prompt));
    const triggeredSkills = falseNegatives.length === 0 && falsePositives.length === 0 ? [slug] : [];

    return {
      outputText: JSON.stringify({
        skill: slug,
        shouldTriggerCount: tests.shouldTrigger.length,
        shouldNotTriggerCount: tests.shouldNotTrigger.length,
        falseNegatives,
        falsePositives,
      }),
      triggeredSkills,
      transcript: [
        { role: 'system', text: `Evaluated skill trigger tests for ${slug}` },
        { role: 'assistant', text: JSON.stringify({ falseNegatives, falsePositives }) },
      ],
    };
  }

  private async executeMemoryEngineSuite(run: EvalRunEntity, loaded: LoadedEvalSuite, signal?: AbortSignal): Promise<EvalTrialEntity> {
    const startedAt = Date.now();
    const trial = await this.trialRepo.create({
      runId: run.id,
      caseId: loaded.cases[0]?.id ?? 'memory-engine-fixtures',
      variant: 'baseline',
      trialIndex: 0,
      status: EvalRunStatus.RUNNING,
    });
    if (!this.memoryEngineEvaluator || !this.memoryEngineStore) {
      return (await this.trialRepo.update(trial.id, {
        status: EvalRunStatus.FAILED,
        passed: false,
        score: 0,
        error: 'MemoryEngineIsolatedEvaluatorService is unavailable',
        durationMs: Date.now() - startedAt,
      })) as EvalTrialEntity;
    }
    const scopeType = loaded.scope === 'user' ? MemoryStoreScopeType.USER : MemoryStoreScopeType.PROJECT;
    const scopeId = scopeType === MemoryStoreScopeType.PROJECT ? (run.projectId ?? '') : '';
    const active = await this.memoryEngineStore.read({ backend: 'operational' as never, scope: { type: scopeType, id: scopeId } });
    const report = await this.memoryEngineEvaluator.evaluate(
      active.revision.document,
      scopeType === MemoryStoreScopeType.USER ? 'user' : 'project',
      scopeId,
      active.revision.executionBindings,
      signal,
    );
    const passed = report.passed === true;
    const tokensIn = typeof report.inputTokens === 'number' ? report.inputTokens : 0;
    const tokensOut = typeof report.outputTokens === 'number' ? report.outputTokens : 0;
    return (await this.trialRepo.update(trial.id, {
      status: EvalRunStatus.COMPLETED,
      passed,
      score: typeof report.accuracy === 'number' ? report.accuracy : passed ? 1 : 0,
      outputText: JSON.stringify(report),
      tokensIn,
      tokensOut,
      costUsd: estimateTokenCost(tokensIn, tokensOut),
      durationMs: Date.now() - startedAt,
    })) as EvalTrialEntity;
  }

  private async buildLightweightSystemPrompt(
    loaded: LoadedEvalSuite,
    variant: EvalTrialVariant,
    proposalChange?: Record<string, unknown> | null,
    projectId?: string | null,
    roots?: { projectAgentsRoot?: string; userAgentsRoot?: string },
  ): Promise<string> {
    const targetId = this.extractTargetId(loaded.suite.targetRef);
    let basePrompt = `You are evaluating target ${loaded.suite.targetRef}. Respond directly and accurately.`;
    if (loaded.suite.targetType === EvalTargetType.AGENT_PROMPT && targetId) {
      const agent = await this.findAgentByRefOrSlug(targetId, loaded.slug, projectId);
      if (agent?.systemPrompt) basePrompt = agent.systemPrompt;
    } else if (loaded.suite.targetType === EvalTargetType.SKILL) {
      if (variant === 'with_skill' && targetId) {
        const skill = await this.findSkillByRefOrSlug(targetId, loaded.slug, true);
        const skillMd = skill?.files?.find((file) => file.path === 'SKILL.md' || file.path.toLowerCase() === 'skill.md');
        if (skillMd?.content) basePrompt = `${basePrompt}\n\n## Active Skill (${skill?.name})\n${skillMd.content}`;
      }
      basePrompt = `${basePrompt}\n\nRespond directly in text with the exact guidance or procedure requested; no external tools are available in this lightweight evaluation.`;
    } else if (loaded.suite.targetType === EvalTargetType.HOOK || loaded.suite.targetType === EvalTargetType.TOOL) {
      const projectRoot = await this.resolveProjectRoot(projectId, roots?.projectAgentsRoot);
      const source = await readHookOrToolSource({
        suite: loaded,
        variant,
        proposalChange,
        projectRoot,
        projectAgentsRoot: roots?.projectAgentsRoot,
        userAgentsRoot: roots?.userAgentsRoot,
      });
      if (source) basePrompt = `${basePrompt}\n\n## Target Source\n\`\`\`ts\n${source}\n\`\`\``;
    }

    if (variant === 'candidate' && proposalChange) {
      if (typeof proposalChange.systemPrompt === 'string' && proposalChange.systemPrompt.trim()) {
        return proposalChange.systemPrompt;
      }
      if (typeof proposalChange.systemPromptDelta === 'string' && proposalChange.systemPromptDelta.trim()) {
        return `${basePrompt}\n\n${proposalChange.systemPromptDelta.trim()}`;
      }
    }
    return basePrompt;
  }

  private async resolveProjectRoot(projectId?: string | null, projectAgentsRoot?: string): Promise<string | null> {
    if (projectAgentsRoot) return dirname(projectAgentsRoot);
    if (projectId && this.dataSource?.hasMetadata(ProjectEntity)) {
      const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as never });
      if (project?.localFolderPath) return project.localFolderPath;
    }
    return null;
  }

  private async resolveProposalMatchSlugs(proposal: EvalProposalEntity): Promise<string[]> {
    const slugs = new Set<string>();
    const addSlug = (raw: string | null | undefined) => {
      const normalized = raw ? toDotAgentsSlug(raw, 80, '') : '';
      if (normalized) slugs.add(normalized);
    };
    addSlug(proposal.targetName);
    const change = proposal.proposedChange ?? {};
    if (typeof change.slug === 'string') addSlug(change.slug);
    if (typeof change.name === 'string') addSlug(change.name);
    if (typeof proposal.targetId === 'string') addSlug(proposal.targetId.split('/').pop());
    if (typeof change.path === 'string') {
      const parts = change.path.replaceAll('\\', '/').split('/').filter(Boolean);
      const resourceIdx = parts.findIndex((p) => ['agents', 'skills', 'lines', 'hooks', 'tools'].includes(p));
      if (resourceIdx >= 0 && parts[resourceIdx + 1]) {
        const segment = parts[resourceIdx + 2] && parts[resourceIdx + 2].endsWith('.ts') ? parts[resourceIdx + 2] : parts[resourceIdx + 1];
        addSlug(segment.replace(/\.ts$|\.md$/i, ''));
      }
    }
    if (proposal.targetId && this.dataSource) {
      if (proposal.targetType === EvalTargetType.AGENT_PROMPT && this.dataSource.hasMetadata(AgentEntity)) {
        const agent = await this.dataSource
          .getRepository(AgentEntity)
          .findOneBy({ id: proposal.targetId as never })
          .catch(() => null);
        addSlug(agent?.name);
      } else if (proposal.targetType === EvalTargetType.AGENCY && this.dataSource.hasMetadata(AgencyEntity)) {
        const agency = await this.dataSource
          .getRepository(AgencyEntity)
          .findOneBy({ id: proposal.targetId as never })
          .catch(() => null);
        addSlug(agency?.name);
      } else if (proposal.targetType === EvalTargetType.SKILL && this.dataSource.hasMetadata(SkillEntity)) {
        const skill = await this.dataSource
          .getRepository(SkillEntity)
          .findOneBy({ id: proposal.targetId as never })
          .catch(() => null);
        addSlug(skill?.name);
      }
    }
    return [...slugs];
  }

  private async findAgentByRefOrSlug(targetId: string, suiteSlug: string, projectId?: string | null): Promise<AgentEntity | null> {
    if (!this.dataSource?.hasMetadata(AgentEntity)) return null;
    const repo = this.dataSource.getRepository(AgentEntity);
    const direct = await repo.findOne({ where: [{ id: targetId as never }, { name: targetId }] });
    if (direct) return direct;
    const wanted = new Set([toDotAgentsSlug(targetId, 80, ''), toDotAgentsSlug(suiteSlug, 80, '')].filter(Boolean));
    const candidates = await repo.find(projectId ? { where: { scopeProjectId: projectId as never } } : undefined);
    const scopedMatch = candidates.find((agent) => wanted.has(toDotAgentsSlug(agent.name, 80, '')));
    if (scopedMatch || !projectId) return scopedMatch ?? null;
    const allAgents = await repo.find();
    return allAgents.find((agent) => wanted.has(toDotAgentsSlug(agent.name, 80, ''))) ?? null;
  }

  private async findSkillByRefOrSlug(targetId: string, suiteSlug: string, withFiles = false): Promise<SkillEntity | null> {
    if (!this.dataSource?.hasMetadata(SkillEntity)) return null;
    const repo = this.dataSource.getRepository(SkillEntity);
    const relations = withFiles ? { files: true } : undefined;
    const direct = await repo.findOne({ where: [{ id: targetId as never }, { name: targetId }], relations });
    if (direct) return direct;
    const wanted = new Set([toDotAgentsSlug(targetId, 80, ''), toDotAgentsSlug(suiteSlug, 80, '')].filter(Boolean));
    const allSkills = await repo.find({ relations });
    return allSkills.find((skill) => wanted.has(toDotAgentsSlug(skill.name, 80, ''))) ?? null;
  }

  private async invokeModelDirectly(system: string, prompt: string, signal?: AbortSignal, requestedModel?: string | null): Promise<EvalExecutionOutput> {
    const invoked = await invokeEvalLanguageModel({
      ai: this.ai,
      dataSource: this.dataSource,
      requestedModel,
      signal,
      run: async (instance, sdk) => {
        const result = await sdk.generateText({
          model: instance as never,
          temperature: 0,
          maxOutputTokens: 2048,
          maxRetries: 0,
          abortSignal: signal,
          system,
          prompt,
        });
        return {
          text: result.text,
          tokensIn: result.totalUsage?.inputTokens ?? 0,
          tokensOut: result.totalUsage?.outputTokens ?? 0,
        };
      },
    });
    return {
      outputText: invoked.text,
      tokensIn: invoked.tokensIn,
      tokensOut: invoked.tokensOut,
      costUsd: estimateTokenCost(invoked.tokensIn, invoked.tokensOut),
      transcript: [
        { role: 'system', text: system },
        { role: 'user', text: prompt },
        { role: 'assistant', text: invoked.text, model: invoked.modelName, provider: invoked.providerName },
      ],
    };
  }

  private buildJudgeRunner(
    lightweightInvoker?: (prompt: string, systemPrompt: string, judgeModel?: string, signal?: AbortSignal) => Promise<EvalExecutionOutput>,
  ): EvalJudgeRunner {
    return {
      judgeBinary: async ({ rubric, prompt, outputText, sandboxDiff, judgeModel, signal }) => {
        const system = [
          'You are an isolated, strictly skeptical binary eval judge.',
          'Anti-sycophancy: judge strictly from observable evidence against the rubric.',
          'Return ONLY JSON: {"passed": true|false, "reason": "concise evidence-backed explanation"}.',
        ].join('\n');
        const userPayload = JSON.stringify({ rubric, prompt, outputText, ...(sandboxDiff ? { sandboxDiff } : {}) });
        const result = lightweightInvoker
          ? await lightweightInvoker(userPayload, system, judgeModel, signal)
          : await this.invokeModelDirectly(system, userPayload, signal, judgeModel);
        return parseJudgeVerdict(result.outputText);
      },
    };
  }

  private resolveDefaultSandboxExecutor(): EvalSandboxExecutorHook | null {
    if (!this.modules) return null;
    try {
      return this.modules.get<EvalSandboxExecutorHook>(EVAL_SANDBOX_EXECUTOR, { strict: false }) ?? null;
    } catch {
      return null;
    }
  }

  private async emitRegressionFailedEvent(run: EvalRunEntity): Promise<void> {
    if (run.triggeredBy?.includes('eval-run-failed')) return;
    if (this.modules && run.projectId) {
      const fireEvent = this.modules.get(FireEventTriggerUseCase, { strict: false });
      await fireEvent
        ?.execute({
          type: TriggerType.EVAL_RUN_FAILED,
          projectId: run.projectId,
          context: `Regression eval suite "${run.suiteSlug}" failed threshold (passRate=${run.summaryJson?.passRate ?? 0}).`,
        })
        .catch(() => undefined);
      const notify = this.modules.get(CreateNotificationUseCase, { strict: false });
      await notify
        ?.execute({
          type: NotificationType.EVAL_RUN_FAILED,
          title: `Eval regression failed: ${run.suiteSlug}`,
          description: `Pass rate ${Math.round((run.summaryJson?.passRate ?? 0) * 100)}% fell below threshold.`,
          metadata: { runId: run.id, suiteSlug: run.suiteSlug, projectId: run.projectId },
        })
        .catch(() => undefined);
    }
  }

  private extractTargetId(targetRef: string): string | null {
    const colon = targetRef.indexOf(':');
    return colon >= 0 ? targetRef.slice(colon + 1) : targetRef || null;
  }
}
