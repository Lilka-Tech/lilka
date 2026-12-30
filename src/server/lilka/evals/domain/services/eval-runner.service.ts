import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import { MemoryEngineStoreService } from '@/server/lilka/memories/domain/services/memory-engine-store.service';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { CreateNotificationUseCase } from '@/server/lilka/notifications/domain/use-cases/create-notification.use-case';
import { ProviderEntity } from '@/server/lilka/providers/domain/entities/provider.entity';
import { SkillEntity } from '@/server/lilka/skills/domain/entities/skill.entity';
import { FireEventTriggerUseCase } from '@/server/lilka/triggers/domain/use-cases/fire-event-trigger.use-case';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { EvalRunStatus } from '@/server/shared/enums/evals/eval-run-status.enum';
import { EvalTargetType } from '@/server/shared/enums/evals/eval-target-type.enum';
import { NotificationType } from '@/server/shared/enums/notifications/notification-type.enum';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { EvalRunEntity } from '../entities/eval-run.entity';
import type { EvalTrialEntity } from '../entities/eval-trial.entity';
import type { EvalCaseDefinition, EvalHumanOverride, EvalTrialVariant, LoadedEvalSuite } from '../eval-suite.types';
import { EvalProposalRepository } from '../repositories/eval-proposal.repository';
import { EvalRunRepository } from '../repositories/eval-run.repository';
import { EvalTrialRepository } from '../repositories/eval-trial.repository';
import { DotAgentsEvalSuiteStoreService } from './dotagents-eval-suite-store.service';
import { EvalGraderService, type EvalJudgeRunner } from './eval-grader.service';
import { summarizeEvalRun } from './eval-metrics.helper';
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
    let suiteSlug = options?.suiteSlug ?? proposal.suiteSlug ?? undefined;
    if (!suiteSlug) {
      const suites = await this.suiteStore.listSuites({
        projectId: proposal.projectId,
        projectAgentsRoot: options?.projectAgentsRoot,
        userAgentsRoot: options?.userAgentsRoot,
      });
      const matching = suites.find(
        (suite) =>
          suite.suite.targetType === proposal.targetType &&
          (!proposal.targetId || suite.suite.targetRef.endsWith(`:${proposal.targetId}`) || suite.suite.targetRef === proposal.targetId),
      );
      suiteSlug = matching?.slug ?? suites.find((suite) => suite.suite.targetType === proposal.targetType)?.slug;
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

    const systemPrompt = await this.buildLightweightSystemPrompt(input.suite, input.variant, input.proposalChange);
    if (input.lightweightInvoker) {
      return input.lightweightInvoker(input.evalCase.prompt, systemPrompt, input.suite.suite.judgeModel, input.signal);
    }

    return this.invokeModelDirectly(systemPrompt, input.evalCase.prompt, input.signal);
  }

  private async executeSkillTriggerEval(loaded: LoadedEvalSuite, evalCase: EvalCaseDefinition): Promise<EvalExecutionOutput> {
    const slug = this.extractTargetId(loaded.suite.targetRef) ?? loaded.suite.targetRef;
    const skill = this.dataSource?.hasMetadata(SkillEntity)
      ? await this.dataSource.getRepository(SkillEntity).findOne({
          where: [{ id: slug as never }, { name: slug }],
        })
      : null;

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
  ): Promise<string> {
    const targetId = this.extractTargetId(loaded.suite.targetRef);
    let basePrompt = `You are evaluating target ${loaded.suite.targetRef}. Respond directly and accurately.`;
    if (loaded.suite.targetType === EvalTargetType.AGENT_PROMPT && targetId && this.dataSource?.hasMetadata(AgentEntity)) {
      const agent = await this.dataSource.getRepository(AgentEntity).findOne({
        where: [{ id: targetId as never }, { name: targetId }],
      });
      if (agent?.systemPrompt) basePrompt = agent.systemPrompt;
    } else if (loaded.suite.targetType === EvalTargetType.SKILL && variant === 'with_skill' && targetId && this.dataSource?.hasMetadata(SkillEntity)) {
      const skill = await this.dataSource.getRepository(SkillEntity).findOne({
        where: [{ id: targetId as never }, { name: targetId }],
        relations: { files: true },
      });
      const skillMd = skill?.files?.find((file) => file.path === 'SKILL.md' || file.path.toLowerCase() === 'skill.md');
      if (skillMd?.content) basePrompt = `${basePrompt}\n\n## Active Skill (${skill?.name})\n${skillMd.content}`;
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

  private async invokeModelDirectly(system: string, prompt: string, signal?: AbortSignal): Promise<EvalExecutionOutput> {
    if (!this.ai || !this.dataSource) {
      throw new BadRequestException('No model runtime configured for lightweight eval execution');
    }
    const model = await this.dataSource.getRepository(ModelEntity).findOne({
      where: {},
      relations: { provider: true },
      order: { createdAt: 'ASC' } as never,
    });
    if (!model) throw new BadRequestException('No configured model found for eval execution');
    const provider = model.provider ?? (await this.dataSource.getRepository(ProviderEntity).findOne({ where: {} }));
    if (!provider) throw new BadRequestException('Model provider unavailable for eval execution');
    const instance = await this.ai.getModelInstanceAsync({
      name: model.name,
      provider: { name: provider.name, apiKey: provider.apiKey ?? '', baseUrl: provider.baseUrl ?? '', authFields: provider.authFields ?? [] },
    });
    const sdk = await loadAiRuntime();
    const result = await sdk.generateText({
      model: instance as never,
      temperature: 0,
      maxOutputTokens: 2048,
      maxRetries: 0,
      abortSignal: signal,
      system,
      prompt,
    });
    const tokensIn = result.totalUsage?.inputTokens ?? 0;
    const tokensOut = result.totalUsage?.outputTokens ?? 0;
    return {
      outputText: result.text,
      tokensIn,
      tokensOut,
      costUsd: estimateTokenCost(tokensIn, tokensOut),
      transcript: [
        { role: 'system', text: system },
        { role: 'user', text: prompt },
        { role: 'assistant', text: result.text },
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
          : await this.invokeModelDirectly(system, userPayload, signal);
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
