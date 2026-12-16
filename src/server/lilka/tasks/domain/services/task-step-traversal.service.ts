import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { buildProtocolNudgeUserMessage } from '@/server/lilka/messages/domain/services/agency-orchestration-operational';
import { resolveSendTaskTargetStepId as resolveNamedSendTaskTargetStepId } from '@/server/lilka/messages/domain/services/send-task-route-validation';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import {
  AGENCY_FAIL_STEP_NAME,
  AGENCY_FINAL_STEP_NAME,
  type AgencyOutcomeLabel,
  isAgencyOutcomeLabel,
} from '@/server/shared/constants/agency-final-step.constants';
import { isFailStepKind, isFinalStepKind, isQualityGateStepKind, isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import type { UUID } from '@/server/shared/types/uuid';
import type { ExecutableAgencyStep, ExecutionRuntime, ParallelBranchResult, StepRunResult } from '../../domain/use-cases/types';
import { AgencyContract } from '../contracts/agency.contract';
import { MessageContract } from '../contracts/message.contract';
import { isTaskCancelledError } from '../errors/task-cancelled.error';
import type { TaskTerminalOutcome } from '../types/task.types';
import { QualityGateEvaluator } from './quality-gate-evaluator.service';
import { StepPreparationService } from './step-preparation.service';
import { StepStateManager } from './step-state-manager.service';
import { TaskCancellationHandler } from './task-cancellation-handler.service';
import { resolveExecutionCheckpoint } from './task-execution-checkpoint.service';
import { TaskProgressPublisher } from './task-progress-publisher.service';
import { accumulateStepUsage } from './task-usage.helper';

type PendingStepRoute = {
  targetStepId: string;
  input: string;
  label?: AgencyOutcomeLabel;
};

@Injectable()
export class TaskStepTraversalService {
  constructor(
    private readonly messageService: MessageContract,
    private readonly agencyService: AgencyContract,
    private readonly cancellationHandler: TaskCancellationHandler,
    private readonly progressPublisher: TaskProgressPublisher,
    private readonly prep: StepPreparationService,
    private readonly state: StepStateManager,
    private readonly qualityGateEvaluator: QualityGateEvaluator,
    private readonly agencyFinalStepService: AgencyFinalStepService,
    @InjectPinoLogger(TaskStepTraversalService.name)
    private readonly logger: PinoLogger,
  ) {}

  async executePlannedStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep, routeLabel?: AgencyOutcomeLabel): Promise<StepRunResult> {
    if (isFinalStepKind(step.stepKind)) return this.executeTerminalStep(runtime, input, step, routeLabel ?? 'concluído');
    if (isFailStepKind(step.stepKind)) return this.executeTerminalStep(runtime, input, step, routeLabel ?? 'falha');
    if (step.parallelChildren?.length) {
      if (step.agent?.id || step.subAgency?.id) return this.executeStepThenParallelChildren(runtime, input, step);
      return this.executeParallelStep(runtime, input, step);
    }
    if (step.subAgency?.id) return this.executeSubAgencyStep(runtime, input, step);
    if (step.agent?.id) return this.executeAgentStepWithRepeats(runtime, input, step);
    throw new Error(`Station "${step.name}" has no executable agent, sub-line, or parallel children.`);
  }

  private async executeParallelStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const attempt = this.nextAttempt(runtime, step.id);
    await this.state.markStepRunning(runtime, step, input, attempt);
    await this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
    const children = [...(step.parallelChildren ?? [])]
      .filter((child) => this.prep.isExecutableStep(child))
      .sort((left, right) => (left.order ?? 0) - (right.order ?? 0) || left.id.localeCompare(right.id));
    try {
      const results = await this.executeParallelChildren(runtime, input, children);
      const failed = this.firstParallelFailure(results);
      if (failed) throw failed.error;
      const output = this.prep.combineParallelOutputs(step, results);
      await this.state.completeStep(runtime, step, input, output, attempt);
      return { output, attempt, serverContinuation: this.resolveParallelContinuation(step, output) };
    } catch (error) {
      if (isTaskCancelledError(error)) throw error;
      await this.state.failStep(runtime, step, input, attempt, error);
      throw error;
    }
  }

  /** Executes the fan-out source, then runs each direct child concurrently. */
  private async executeStepThenParallelChildren(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const sourceResult = step.subAgency?.id
      ? await this.executeSubAgencyStep(runtime, input, step)
      : await this.executeAgentStepWithRepeats(runtime, input, step);
    if (sourceResult.taskOutcome || sourceResult.subagencyExit) return sourceResult;

    const children = [...(step.parallelChildren ?? [])]
      .filter((child) => this.prep.isExecutableStep(child))
      .sort((left, right) => (left.order ?? 0) - (right.order ?? 0) || left.id.localeCompare(right.id));
    try {
      const results = await this.executeParallelChildren(runtime, sourceResult.output, children);
      const failed = this.firstParallelFailure(results);
      if (failed) throw failed.error;
      const output = [`Saída de ${step.name}:`, sourceResult.output, this.prep.combineParallelOutputs(step, results)].join('\n\n');
      return { output, attempt: sourceResult.attempt, serverContinuation: this.resolveParallelContinuation(step, output) };
    } catch (error) {
      if (isTaskCancelledError(error)) throw error;
      throw error;
    }
  }

  private async executeParallelChildren(runtime: ExecutionRuntime, input: string, children: ExecutableAgencyStep[]): Promise<ParallelBranchResult[]> {
    const controllers = children.map(() => new AbortController());
    const abortChildren = () => {
      controllers.forEach((controller) => {
        controller.abort();
      });
    };
    if (runtime.abortSignal.aborted) abortChildren();
    else runtime.abortSignal.addEventListener('abort', abortChildren, { once: true });
    try {
      return await Promise.all(
        children.map((child, index) =>
          this.executeParallelChild(runtime, input, child, controllers[index]).then((result) => {
            if (!result.ok && !isTaskCancelledError(result.error)) {
              controllers.forEach((controller, siblingIndex) => {
                if (siblingIndex !== index) controller.abort();
              });
            }
            return result;
          }),
        ),
      );
    } finally {
      runtime.abortSignal.removeEventListener('abort', abortChildren);
    }
  }

  private async executeParallelChild(
    runtime: ExecutionRuntime,
    input: string,
    child: ExecutableAgencyStep,
    controller: AbortController,
  ): Promise<ParallelBranchResult> {
    const childRuntime: ExecutionRuntime = {
      ...runtime,
      abortSignal: controller.signal,
      abortTask: () => controller.abort(),
      agencyStack: [...runtime.agencyStack],
      invocationPath: runtime.invocationPath.map((scope) => ({ ...scope })),
    };
    try {
      child.completionMode = 'parallel_branch';
      const result = await this.executePlannedStep(childRuntime, input, child);
      const childExecution = this.state.findStepExecution(runtime.stepExecutions, child.id, result.attempt);
      if (childExecution?.status === 'running') await this.state.completeStep(runtime, child, input, result.output, result.attempt, childExecution.visitId);
      return { ok: true, step: child, output: result.output };
    } catch (error) {
      return { ok: false, step: child, error };
    }
  }

  private resolveParallelContinuation(step: ExecutableAgencyStep, combinedOutput: string): NonNullable<StepRunResult['serverContinuation']> {
    const destinations = step.allowedNextStepIds ?? [];
    if (destinations.length !== 1) throw new Error(`Parallel station "${step.name}" must have exactly one next station after its agents finish.`);
    return { instruction: combinedOutput, targetStepId: destinations[0] };
  }

  firstParallelFailure(results: ParallelBranchResult[]): Extract<ParallelBranchResult, { ok: false }> | null {
    return (
      results.find((result): result is Extract<ParallelBranchResult, { ok: false }> => !result.ok && !isTaskCancelledError(result.error)) ??
      results.find((result): result is Extract<ParallelBranchResult, { ok: false }> => !result.ok) ??
      null
    );
  }

  private async executeSubAgencyStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const subAgencyId = step.subAgency?.id;
    if (!subAgencyId) throw new Error(`Station "${step.name}" has no sub-line configured.`);
    if (runtime.agencyStack.includes(subAgencyId)) throw new Error(`Sub-line cycle detected while executing "${step.name}".`);

    const destinations = step.allowedNextStepIds ?? [];
    if (destinations.length !== 1) throw new Error(`Sub-line station "${step.name}" must have exactly one next station.`);
    const attempt = this.nextAttempt(runtime, step.id);
    const wrapperVisitId = crypto.randomUUID();
    await this.state.markStepRunning(runtime, step, input, attempt, wrapperVisitId);
    await this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);

    try {
      await this.agencyFinalStepService.ensureTerminalSteps(subAgencyId as UUID);
      const agency = await this.agencyService.queryAgencyById(subAgencyId);
      if (!agency) throw new Error(`Sub-line ${subAgencyId} not found`);
      const subSteps = this.prep
        .prepareExecutableSteps(agency.steps ?? [])
        .filter((step) => !step.parentId)
        .sort((left, right) => left.id.localeCompare(right.id));
      const subFinalStepId = this.agencyFinalStepService.resolveFinalStepId(subSteps);
      const subFailStepId = this.agencyFinalStepService.resolveFailStepId(subSteps);
      const subEntryStepId = agency.entryStepId ?? subSteps[0]?.id ?? '';
      const subCheckpoint = resolveExecutionCheckpoint(subSteps, runtime.stepExecutions, input, {
        entryStepId: subEntryStepId,
        resumeStepId: runtime.task.stepId,
      });
      runtime.agencyStack.push(subAgencyId);
      runtime.invocationPath.push({
        agencyId: subAgencyId,
        agencyName: agency.name,
        wrapperStepId: step.id,
        wrapperStepName: step.name,
        wrapperVisitId,
        wrapperAttempt: attempt,
      });
      const { output, bypasses, subagencyExit, taskOutcome } = await this.executeStepSequence(runtime, subSteps, subCheckpoint.input, {
        finalStepId: subFinalStepId,
        failStepId: subFailStepId,
        initialStepId: subEntryStepId || undefined,
        initialStepIndex: subCheckpoint.stepIndex,
      });
      runtime.invocationPath.pop();
      runtime.agencyStack.pop();
      const finalOutput = this.qualityGateEvaluator.appendBypassSummary(output, bypasses);
      if (taskOutcome) throw new Error('SUBAGENCY_ROOT_TERMINATION_FORBIDDEN: a sub-line must return to its parent.');
      if (!subagencyExit) throw new Error('SUBAGENCY_COMPLETION_REQUIRED: the terminal internal station must call send_task to Finalizado.');
      if (subagencyExit.failed) {
        if (isQualityGateStepKind(step.stepKind)) {
          await this.state.completeStep(runtime, step, input, finalOutput, attempt);
          return {
            output: JSON.stringify({ status: 'changes_required', feedback: finalOutput || `Sub-line "${agency.name}" failed.` }),
            attempt,
          };
        }
        throw new Error(`SUBAGENCY_FAILED: Sub-line "${agency.name}" terminated in failure: ${finalOutput}`);
      }
      if (subagencyExit.targetStepId) {
        if ((runtime.task.collaborationProtocolVersion ?? 1) >= 3) {
          throw new Error('SUBAGENCY_TARGET_FORBIDDEN: send_task to Finalizado returns output only; the parent owns routing.');
        }
        if (subagencyExit.targetStepId !== destinations[0]) {
          throw new Error('SUBAGENCY_TARGET_MISMATCH: legacy targetStepId must match the wrapper continuation.');
        }
      }
      await this.state.completeStep(runtime, step, input, finalOutput, attempt);
      return {
        output: finalOutput,
        attempt,
        serverContinuation: { instruction: finalOutput, targetStepId: destinations[0] },
      };
    } catch (error) {
      if (runtime.invocationPath.at(-1)?.wrapperVisitId === wrapperVisitId) runtime.invocationPath.pop();
      if (runtime.agencyStack.at(-1) === subAgencyId) runtime.agencyStack.pop();
      if (isTaskCancelledError(error)) throw error;
      await this.state.failStep(runtime, step, input, attempt, error);
      throw error;
    }
  }

  private async executeAgentStepWithRepeats(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const visitId = crypto.randomUUID();
    const repeatCount = this.prep.executionCount(step);
    let currentInput = input;
    let lastAttempt = 0;
    let lastAttemptId: string | undefined;
    let sendTasks: Array<{ instruction: string; targetStepId?: string | null }> | undefined;
    let subagencyExit: { output: string; targetStepId?: string | null } | null = null;

    for (let repeat = 0; repeat < repeatCount; repeat += 1) {
      await this.cancellationHandler.throwIfCancelled(runtime.task.id, runtime.abortSignal);
      const attempt = this.nextAttempt(runtime, step.id);
      const attemptId = crypto.randomUUID();
      lastAttempt = attempt;
      lastAttemptId = attemptId;
      await this.state.markStepRunning(runtime, step, currentInput, attempt, visitId);
      await this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
      if (step.agent?.id) await runtime.onAgentStepStart?.(step, attemptId);
      try {
        const result = await this.executeAgentStep(
          runtime.task.id,
          currentInput,
          step,
          runtime.usage,
          runtime.abortSignal,
          runtime.completedStepIds.size === 0 && repeat === 0 ? 'user-input' : 'previous-step-output',
          runtime.task.context ?? undefined,
          runtime.task.attachments ?? undefined,
          runtime.agencyStack.length > 1,
          runtime.stepExecutions,
          runtime.task.input ?? undefined,
          false,
          this.isTerminalCapableStep(step),
          runtime.task.projectId,
          attemptId,
          visitId,
          step.completionMode ?? 'handoff',
          runtime.task.collaborationProtocolVersion ?? 1,
        );
        if (repeat < repeatCount - 1 || result.subagencyExit || isQualityGateStepKind(step.stepKind)) {
          await this.state.completeStep(runtime, step, currentInput, result.output, attempt, visitId);
        }
        currentInput = result.output;
        sendTasks = result.sendTasks;
        subagencyExit = result.subagencyExit ?? null;
        if (subagencyExit) {
          currentInput = subagencyExit.output;
          break;
        }
      } catch (error) {
        if (isTaskCancelledError(error)) throw error;
        await this.state.failStep(runtime, step, currentInput, attempt, error);
        throw error;
      } finally {
        if (step.agent?.id) await runtime.onAgentStepEnd?.(step, attemptId);
      }
    }

    return { output: currentInput, attempt: lastAttempt, attemptId: lastAttemptId, stepVisitId: visitId, sendTasks, subagencyExit };
  }

  async executeAgentStep(
    taskId: string,
    input: string,
    step: ExecutableAgencyStep,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null; costStatus?: 'local' | 'calculated' | 'unavailable' },
    abortSignal: AbortSignal,
    inputSource: 'user-input' | 'previous-step-output' = 'previous-step-output',
    context?: { currentPath?: string },
    attachments?: { path: string; mimeType?: string }[],
    executingSubagency = false,
    stepExecutions?: import('../types/task.types').StepExecutionRecord[],
    originalTaskInput?: string,
    forceSendTaskHandoff = false,
    _terminalStep = false,
    projectId?: string | null,
    attemptId?: string | null,
    stepVisitId?: string | null,
    completionMode: import('../types/task.types').AgencyCompletionMode = 'handoff',
    collaborationProtocolVersion = 3,
  ): Promise<{
    output: string;
    sendTasks?: Array<{ instruction: string; targetStepId?: string | null; label?: AgencyOutcomeLabel | null }>;
    subagencyExit?: { output: string; targetStepId?: string | null; failed?: boolean } | null;
  }> {
    if (!step.agent?.id) throw new Error(`Station "${step.name}" has no agent configured.`);
    const result = await this.cancellationHandler.promiseWithAbort(
      this.messageService.generateStepMessage({
        taskId,
        collaborationProtocolVersion,
        attemptId,
        stepVisitId,
        projectId,
        stepId: step.id,
        input,
        originalTaskInput,
        inputSource,
        delegatedAgencyExecution: executingSubagency,
        context,
        attachments,
        abortSignal,
        canExitSubagency: completionMode === 'subagency_terminal',
        terminalStep: completionMode === 'task_terminal',
        completionMode,
        resolveStepExecutions: stepExecutions ? async () => [...stepExecutions] : undefined,
        forceSendTaskHandoff,
      }),
      taskId,
      abortSignal,
    );
    this.cancellationHandler.throwIfCancelled(taskId, abortSignal);
    accumulateStepUsage(result.usage, usage);
    return { output: result.output, sendTasks: result.sendTasks, subagencyExit: result.subagencyExit };
  }

  private isTerminalCapableStep(step: ExecutableAgencyStep): boolean {
    return step.terminalCapable === true;
  }

  private nextAttempt(runtime: ExecutionRuntime, stepId: string): number {
    const next = (runtime.attemptsByStep.get(stepId) ?? 0) + 1;
    runtime.attemptsByStep.set(stepId, next);
    return next;
  }

  async executeStepSequence(
    runtime: ExecutionRuntime,
    steps: ExecutableAgencyStep[],
    initialInput: string,
    options?: { finalStepId?: string | null; failStepId?: string | null; initialStepIndex?: number; initialStepId?: string },
  ): Promise<{
    output: string;
    bypasses: import('../../domain/use-cases/types').QualityGateBypass[];
    routedToChildTasks: boolean;
    subagencyExit?: { output: string; targetStepId?: string | null; failed?: boolean } | null;
    taskOutcome?: { label: AgencyOutcomeLabel; output: string; terminalOutcome?: TaskTerminalOutcome } | null;
  }> {
    const finalStepId = options?.finalStepId ?? null;
    const failStepId = options?.failStepId ?? null;
    const qualityGateBypasses: import('../../domain/use-cases/types').QualityGateBypass[] = [];
    let currentInput = initialInput;
    let stepIndex = options?.initialStepIndex ?? this.resolveInitialStepIndex(steps, options?.initialStepId);
    let routedToChildTasks = false;
    const pendingRoutes: PendingStepRoute[] = [];
    let pendingFinalLabel: AgencyOutcomeLabel | undefined;
    const visitCounts = new Map<string, number>();
    const nudgedAttempts = new Set<string>();
    const MaxVisitsPerStep = 5;

    while (stepIndex >= 0 && stepIndex < steps.length) {
      const step = steps[stepIndex];
      await this.cancellationHandler.throwIfCancelled(runtime.task.id, runtime.abortSignal);

      // Loop protection: prevent infinite self-routing
      const visits = (visitCounts.get(step.id) ?? 0) + 1;
      visitCounts.set(step.id, visits);
      if (visits > MaxVisitsPerStep && !isTerminalStepKind(step.stepKind)) {
        this.logger.error(`Step "${step.name}" visited ${visits} times (max ${MaxVisitsPerStep}). Routing to fail step.`);
        if (failStepId) {
          const failIndex = steps.findIndex((candidate) => candidate.id === failStepId);
          if (failIndex >= 0) {
            currentInput = `Station "${step.name}" was visited ${visits} times, exceeding the maximum of ${MaxVisitsPerStep}. Possible infinite loop detected.`;
            pendingFinalLabel = 'falha';
            stepIndex = failIndex;
            continue;
          }
        }
        throw new Error(`Station "${step.name}" visited ${visits} times. Possible infinite loop.`);
      }

      const routeLabel = isTerminalStepKind(step.stepKind) ? pendingFinalLabel : undefined;
      pendingFinalLabel = undefined;
      const destinations = step.allowedNextStepIds ?? [];
      step.terminalCapable =
        !isTerminalStepKind(step.stepKind) && (destinations.length === 0 || destinations.every((id) => id === finalStepId || id === failStepId));
      step.completionMode = this.isTerminalCapableStep(step)
        ? runtime.agencyStack.length > 1
          ? 'subagency_terminal'
          : 'task_terminal'
        : step.completionMode === 'parallel_branch'
          ? 'parallel_branch'
          : 'handoff';
      const result = await this.executePlannedStep(runtime, currentInput, step, routeLabel);
      currentInput = result.output;

      if (result.taskOutcome) {
        if (this.isInsideSubAgency(runtime)) {
          return {
            output: result.output,
            bypasses: qualityGateBypasses,
            routedToChildTasks,
            subagencyExit: { output: result.taskOutcome.output },
          };
        }
        return { output: result.output, bypasses: qualityGateBypasses, routedToChildTasks, taskOutcome: result.taskOutcome };
      }

      if (result.subagencyExit) {
        return { output: result.subagencyExit.output, bypasses: qualityGateBypasses, routedToChildTasks, subagencyExit: result.subagencyExit };
      }

      if (result.serverContinuation) {
        const targetIndex = steps.findIndex((candidate) => candidate.id === result.serverContinuation?.targetStepId);
        if (targetIndex < 0) throw new Error(`Server continuation target "${result.serverContinuation.targetStepId}" is not executable in this line run.`);
        routedToChildTasks = true;
        currentInput = result.serverContinuation.instruction;
        pendingFinalLabel = result.serverContinuation.label ?? (result.serverContinuation.targetStepId === failStepId ? 'falha' : 'concluído');
        stepIndex = targetIndex;
        continue;
      }

      // Quality gate retry logic (special case: retries the same/previous step without send_task)
      if (!result.sendTasks?.length && isQualityGateStepKind(step.stepKind)) {
        const gateResult = this.qualityGateEvaluator.evaluate(result.output);
        await this.state.markQualityGateValidation(runtime, step, result.attempt, gateResult.passed, gateResult.feedback);
        await this.progressPublisher.publishQualityGateResult(runtime.task.id, step, gateResult, result.attempt);

        if (!gateResult.passed) {
          const maxRetries = Math.max(1, step.maxRetries ?? 1);
          if (result.attempt < maxRetries) {
            currentInput = this.qualityGateEvaluator.buildRetryInput(gateResult.feedback, result.output);
            stepIndex = this.resolveQualityGateRetryIndex(steps, stepIndex, step);
            continue;
          }

          qualityGateBypasses.push({
            stepName: step.name,
            attempt: result.attempt,
            maxRetries,
            feedback: gateResult.feedback,
          });
          currentInput = this.qualityGateEvaluator.buildBypassInput(gateResult.feedback, result.output, step.name, result.attempt, maxRetries);
        }
      }

      if (result.sendTasks && result.sendTasks.length > 0) {
        // Agent explicitly routed via send_task
        const validRoutes: PendingStepRoute[] = [];

        for (const sendTask of result.sendTasks) {
          const targetStepId = this.resolveSendTaskTargetStepId(steps, sendTask.targetStepId);

          if (!targetStepId) {
            this.logger.warn(`send_task from step "${step.name}" has no targetStepId. send_task requires explicit targeting.`);
            continue;
          }

          if (finalStepId && targetStepId === finalStepId) {
            const fromTerminalWorkStep = step.completionMode === 'task_terminal' || step.completionMode === 'subagency_terminal' || step.terminalCapable;
            if (!fromTerminalWorkStep && (runtime.task.collaborationProtocolVersion ?? 1) >= 2) {
              throw new Error('SEND_TASK_TERMINAL_TARGET: final transitions require the final work station.');
            }
            if (!isAgencyOutcomeLabel(sendTask.label)) {
              if (fromTerminalWorkStep) {
                validRoutes.push({ targetStepId, input: sendTask.instruction, label: 'concluído' });
                continue;
              }
              throw new Error(`Routing to "${AGENCY_FINAL_STEP_NAME}" requires label: cancelado, concluído or falha.`);
            }
            validRoutes.push({ targetStepId, input: sendTask.instruction, label: sendTask.label });
            continue;
          }

          if (failStepId && targetStepId === failStepId) {
            const fromTerminalWorkStep = step.completionMode === 'task_terminal' || step.completionMode === 'subagency_terminal' || step.terminalCapable;
            const explicitlyAllowedFail = Boolean(step.allowedNextStepIds?.includes(targetStepId));
            if (!fromTerminalWorkStep && !explicitlyAllowedFail && (runtime.task.collaborationProtocolVersion ?? 1) >= 2) {
              throw new Error('SEND_TASK_TERMINAL_TARGET: failure transitions require the final work station.');
            }
            validRoutes.push({
              targetStepId,
              input: sendTask.instruction,
              label: sendTask.label && isAgencyOutcomeLabel(sendTask.label) ? sendTask.label : 'falha',
            });
            continue;
          }

          const allowed = step.allowedNextStepIds?.length > 0 ? step.allowedNextStepIds.includes(targetStepId) : true;

          if (!allowed) {
            this.logger.warn(`Agent tried to route to unauthorized step ${targetStepId}. Route blocked.`);
            continue;
          }

          validRoutes.push({ targetStepId, input: sendTask.instruction });
        }

        if (validRoutes.length === 0) {
          // All send_task routes were invalid — route to fail step
          this.logger.warn(`All send_task routes from step "${step.name}" were invalid. Routing to fail step.`);
          if (this.isInsideSubAgency(runtime) && step.completionMode === 'subagency_terminal') {
            await this.state.completeStep(
              runtime,
              step,
              this.state.findStepExecution(runtime.stepExecutions, step.id, result.attempt)?.input ?? currentInput,
              result.output,
              result.attempt,
            );
            return {
              output: result.output,
              bypasses: qualityGateBypasses,
              routedToChildTasks,
              subagencyExit: { output: result.output },
            };
          }

          const invalidRoutesNudgeKey = `${result.attemptId ?? `${result.stepVisitId ?? step.id}:${result.attempt}`}:invalid-routes`;
          if (!isTerminalStepKind(step.stepKind) && !nudgedAttempts.has(invalidRoutesNudgeKey)) {
            nudgedAttempts.add(invalidRoutesNudgeKey);
            this.logger.warn(`Step "${step.name}" emitted invalid send_task routes. Sending protocol nudge in the current attempt.`);
            const attempt = runtime.attemptsByStep.get(step.id) ?? 1;
            try {
              const destinationHints = destinations.map((id) => {
                const candidate = steps.find((entry) => entry.id === id);
                const name = candidate?.name ?? (id === finalStepId ? AGENCY_FINAL_STEP_NAME : id === failStepId ? AGENCY_FAIL_STEP_NAME : 'Unknown station');
                return `${id} (${name})`;
              });
              const nudgeResult = await this.executeAgentStep(
                runtime.task.id,
                [
                  'Your send_task route was rejected because the destination is invalid or unauthorized for this station.',
                  destinationHints.length ? `Allowed destinations: ${destinationHints.join(', ')}.` : '',
                  'Call send_task again now with a valid targetStepId and, when routing to a terminal station, a required label.',
                  '',
                  `Work output to route:\n${currentInput.slice(0, 2000)}`,
                ]
                  .filter(Boolean)
                  .join('\n'),
                step,
                runtime.usage,
                runtime.abortSignal,
                'previous-step-output',
                runtime.task.context ?? undefined,
                runtime.task.attachments ?? undefined,
                runtime.agencyStack.length > 1,
                runtime.stepExecutions,
                runtime.task.input ?? undefined,
                true,
                false,
                runtime.task.projectId,
                result.attemptId,
                result.stepVisitId,
                step.completionMode ?? 'handoff',
                runtime.task.collaborationProtocolVersion ?? 1,
              );
              if (nudgeResult.sendTasks?.length) {
                const nudgeValidRoutes: PendingStepRoute[] = [];
                for (const sendTask of nudgeResult.sendTasks) {
                  const targetStepId = this.resolveSendTaskTargetStepId(steps, sendTask.targetStepId);
                  if (!targetStepId) continue;
                  if (finalStepId && targetStepId === finalStepId) {
                    const fromTerminalWorkStep =
                      step.completionMode === 'task_terminal' || step.completionMode === 'subagency_terminal' || step.terminalCapable;
                    if (!fromTerminalWorkStep && (runtime.task.collaborationProtocolVersion ?? 1) >= 2) continue;
                    if (!isAgencyOutcomeLabel(sendTask.label) && !fromTerminalWorkStep) continue;
                    nudgeValidRoutes.push({
                      targetStepId,
                      input: sendTask.instruction,
                      label: isAgencyOutcomeLabel(sendTask.label) ? sendTask.label : 'concluído',
                    });
                    continue;
                  }
                  if (failStepId && targetStepId === failStepId) {
                    nudgeValidRoutes.push({
                      targetStepId,
                      input: sendTask.instruction,
                      label: sendTask.label && isAgencyOutcomeLabel(sendTask.label) ? sendTask.label : 'falha',
                    });
                    continue;
                  }
                  const allowed = step.allowedNextStepIds?.length > 0 ? step.allowedNextStepIds.includes(targetStepId) : true;
                  if (allowed) nudgeValidRoutes.push({ targetStepId, input: sendTask.instruction });
                }
                if (nudgeValidRoutes.length > 0) {
                  await this.state.completeStep(
                    runtime,
                    step,
                    this.state.findStepExecution(runtime.stepExecutions, step.id, result.attempt)?.input ?? currentInput,
                    nudgeResult.output,
                    result.attempt,
                  );
                  pendingRoutes.unshift(...nudgeValidRoutes.slice(1));
                  const nextRoute = nudgeValidRoutes[0];
                  const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
                  if (targetIndex < 0)
                    throw new Error(`Agent routed to station "${nextRoute.targetStepId}", but that station is not executable in this line run.`);
                  routedToChildTasks = true;
                  currentInput = nextRoute.input;
                  pendingFinalLabel = nextRoute.label;
                  stepIndex = targetIndex;
                  continue;
                }
              }
            } catch (nudgeError) {
              if (isTaskCancelledError(nudgeError)) throw nudgeError;
              this.logger.warn(`Protocol nudge after invalid send_task routes failed for step "${step.name}": ${nudgeError}`);
            }
          }

          if (failStepId) {
            const failIndex = steps.findIndex((candidate) => candidate.id === failStepId);
            if (failIndex >= 0) {
              if (this.isInsideSubAgency(runtime)) {
                await this.state.completeStep(
                  runtime,
                  step,
                  this.state.findStepExecution(runtime.stepExecutions, step.id, result.attempt)?.input ?? currentInput,
                  result.output,
                  result.attempt,
                );
              } else {
                await this.state.failStep(
                  runtime,
                  step,
                  this.state.findStepExecution(runtime.stepExecutions, step.id, result.attempt)?.input ?? currentInput,
                  result.attempt,
                  new Error('Agent emitted only invalid or unauthorized send_task routes.'),
                );
              }
              currentInput = `Agent in station "${step.name}" attempted routing via send_task but all targets were invalid or unauthorized.`;
              pendingFinalLabel = 'falha';
              stepIndex = failIndex;
              continue;
            }
          }
          throw new Error(`Agent requested routing via send_task from station "${step.name}", but no valid target station could be resolved.`);
        }

        await this.state.completeStep(
          runtime,
          step,
          this.state.findStepExecution(runtime.stepExecutions, step.id, result.attempt)?.input ?? currentInput,
          result.output,
          result.attempt,
        );
        pendingRoutes.unshift(...validRoutes.slice(1));
        const nextRoute = validRoutes[0];
        const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
        if (targetIndex < 0) {
          throw new Error(`Agent routed to station "${nextRoute.targetStepId}", but that station is not executable in this line run.`);
        }
        routedToChildTasks = true;
        currentInput = nextRoute.input;
        pendingFinalLabel = nextRoute.label;
        stepIndex = targetIndex;
        continue;
      }

      // Legacy parentId parallel containers are server-owned aggregation nodes,
      // not model actors. Their child outputs advance deterministically and
      // must never be subjected to the agent handoff protocol.
      // NO send_task was returned by the agent — nudge with a retry message before failing.
      if (!isTerminalStepKind(step.stepKind) && !isQualityGateStepKind(step.stepKind)) {
        const nudgeKey = result.attemptId ?? `${result.stepVisitId ?? step.id}:${result.attempt}`;

        if (!nudgedAttempts.has(nudgeKey)) {
          nudgedAttempts.add(nudgeKey);
          // First time: give the agent a second chance with an explicit nudge
          const completionMode = step.completionMode ?? 'handoff';
          this.logger.warn(`Step "${step.name}" completed without calling send_task. Sending protocol nudge in the current attempt.`);
          const attempt = runtime.attemptsByStep.get(step.id) ?? 1;
          try {
            const nudgeResult = await this.executeAgentStep(
              runtime.task.id,
              buildProtocolNudgeUserMessage({
                completionMode,
                workOutput: currentInput,
                allowedDestinations: step.allowedNextStepIds,
              }),
              step,
              runtime.usage,
              runtime.abortSignal,
              'previous-step-output',
              runtime.task.context ?? undefined,
              runtime.task.attachments ?? undefined,
              runtime.agencyStack.length > 1,
              runtime.stepExecutions,
              runtime.task.input ?? undefined,
              true,
              false,
              runtime.task.projectId,
              result.attemptId,
              result.stepVisitId,
              completionMode,
              runtime.task.collaborationProtocolVersion ?? 1,
            );
            if (nudgeResult.sendTasks?.length) {
              // Success! The agent called send_task after the nudge
              currentInput = nudgeResult.output;

              // Process the send_task routes
              const validRoutes: PendingStepRoute[] = [];
              for (const sendTask of nudgeResult.sendTasks) {
                const targetStepId = this.resolveSendTaskTargetStepId(steps, sendTask.targetStepId);
                if (!targetStepId) continue;
                if (finalStepId && targetStepId === finalStepId) {
                  const fromTerminalWorkStep = completionMode === 'task_terminal' || completionMode === 'subagency_terminal' || step.terminalCapable;
                  if (!fromTerminalWorkStep && (runtime.task.collaborationProtocolVersion ?? 1) >= 2) continue;
                  validRoutes.push({
                    targetStepId,
                    input: sendTask.instruction,
                    label: isAgencyOutcomeLabel(sendTask.label) ? sendTask.label : 'concluído',
                  });
                  continue;
                }
                if (failStepId && targetStepId === failStepId) {
                  const fromTerminalWorkStep = completionMode === 'task_terminal' || completionMode === 'subagency_terminal' || step.terminalCapable;
                  if (!fromTerminalWorkStep && (runtime.task.collaborationProtocolVersion ?? 1) >= 2) continue;
                  validRoutes.push({
                    targetStepId,
                    input: sendTask.instruction,
                    label: sendTask.label && isAgencyOutcomeLabel(sendTask.label) ? sendTask.label : 'falha',
                  });
                  continue;
                }
                const allowed = step.allowedNextStepIds?.length > 0 ? step.allowedNextStepIds.includes(targetStepId) : true;
                if (allowed) validRoutes.push({ targetStepId, input: sendTask.instruction });
              }
              if (validRoutes.length > 0) {
                pendingRoutes.unshift(...validRoutes.slice(1));
                const nextRoute = validRoutes[0];
                const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
                if (targetIndex >= 0) {
                  await this.state.completeStep(
                    runtime,
                    step,
                    this.state.findStepExecution(runtime.stepExecutions, step.id, attempt)?.input ?? currentInput,
                    nudgeResult.output,
                    attempt,
                  );
                  routedToChildTasks = true;
                  currentInput = nextRoute.input;
                  pendingFinalLabel = nextRoute.label;
                  stepIndex = targetIndex;
                  continue;
                }
              }
            }
            // Nudge didn't work either — fall through to fail
            currentInput = nudgeResult.output;
          } catch (nudgeError) {
            if (isTaskCancelledError(nudgeError)) throw nudgeError;
            this.logger.error(`Nudge retry failed for step "${step.name}": ${nudgeError instanceof Error ? nudgeError.message : String(nudgeError)}`);
          }
        }

        // Final failure: route to fail step
        await this.state.failStep(
          runtime,
          step,
          currentInput,
          runtime.attemptsByStep.get(step.id) ?? 1,
          new Error(`Step "${step.name}" did not emit the required terminal protocol tool after an explicit nudge.`),
        );
        this.logger.warn(`Step "${step.name}" failed to call send_task after nudge. Routing to "${AGENCY_FAIL_STEP_NAME}".`);
        if (failStepId) {
          const failIndex = steps.findIndex((candidate) => candidate.id === failStepId);
          if (failIndex >= 0) {
            currentInput = `Agent in station "${step.name}" did not use send_task to indicate the next station after being explicitly reminded. The task is being routed to failure. Last output: ${currentInput}`;
            pendingFinalLabel = 'falha';
            stepIndex = failIndex;
            continue;
          }
        }
        throw new Error(`Station "${step.name}" completed without calling send_task. Every agent must use send_task to route the task forward.`);
      }

      // Automated gates follow the declared graph, independent of storage order.
      if (isQualityGateStepKind(step.stepKind)) {
        const nonFeedbackDestinations = (step.allowedNextStepIds ?? []).filter((id) => !this.isQualityGateFeedbackTarget(steps, id, step.id));
        const forwardDestinations =
          nonFeedbackDestinations.length > 1 && failStepId && nonFeedbackDestinations.includes(failStepId)
            ? nonFeedbackDestinations.filter((id) => id !== failStepId)
            : nonFeedbackDestinations;
        if (forwardDestinations.length !== 1) throw new Error(`Quality gate "${step.name}" must have exactly one next station.`);
        const nextIndex = steps.findIndex((candidate) => candidate.id === forwardDestinations[0]);
        if (nextIndex < 0) throw new Error(`Quality gate "${step.name}" targets a station outside this line.`);
        if (forwardDestinations[0] === finalStepId) pendingFinalLabel = 'concluído';
        if (forwardDestinations[0] === failStepId) pendingFinalLabel = 'falha';
        stepIndex = nextIndex;
        continue;
      }

      // Consume pending routes if available
      if (pendingRoutes.length > 0) {
        const nextRoute = pendingRoutes.shift();
        if (!nextRoute) break;
        const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
        if (targetIndex < 0) {
          throw new Error(`Agent routed to station "${nextRoute.targetStepId}", but that station is not executable in this line run.`);
        }
        currentInput = nextRoute.input;
        pendingFinalLabel = nextRoute.label;
        stepIndex = targetIndex;
        continue;
      }

      // Should not reach here — break out of loop
      break;
    }

    return { output: currentInput, bypasses: qualityGateBypasses, routedToChildTasks };
  }

  private resolveInitialStepIndex(steps: ExecutableAgencyStep[], initialStepId?: string): number {
    if (!initialStepId) throw new Error('Line graph has no explicit entryStationId.');
    const index = steps.findIndex((step) => step.id === initialStepId);
    if (index < 0) throw new Error(`Line entry station ${initialStepId} is not available for execution.`);
    return index;
  }

  private async executeTerminalStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep, label: AgencyOutcomeLabel): Promise<StepRunResult> {
    const attempt = this.nextAttempt(runtime, step.id);
    await this.state.markStepRunning(runtime, step, input, attempt);
    await this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
    const output = `[${label}] ${input}`;
    await this.state.completeStep(runtime, step, input, output, attempt);
    if (this.isInsideSubAgency(runtime)) {
      return { output, attempt, subagencyExit: { output: input, failed: isFailStepKind(step.stepKind) || label === 'falha' } };
    }
    return { output, attempt, taskOutcome: { label, output: input } };
  }

  private isInsideSubAgency(runtime: ExecutionRuntime): boolean {
    return runtime.agencyStack.length > 1;
  }

  private resolveSendTaskTargetStepId(steps: ExecutableAgencyStep[], targetStepId?: string | null): string | null {
    const catalog = steps.map((step) => ({ id: step.id, name: step.name }));
    return resolveNamedSendTaskTargetStepId(catalog, targetStepId);
  }

  private resolveQualityGateRetryIndex(steps: ExecutableAgencyStep[], stepIndex: number, step: ExecutableAgencyStep): number {
    const retryId = (step.allowedNextStepIds ?? []).find((id) => this.isQualityGateFeedbackTarget(steps, id, step.id));
    return retryId ? steps.findIndex((candidate) => candidate.id === retryId) : stepIndex;
  }

  private isQualityGateFeedbackTarget(steps: ExecutableAgencyStep[], targetId: string, gateId: string): boolean {
    const byId = new Map(steps.map((candidate) => [candidate.id, candidate]));
    const pending = [targetId];
    const visited = new Set<string>();
    while (pending.length) {
      const id = pending.pop()!;
      if (id === gateId) return true;
      if (visited.has(id)) continue;
      visited.add(id);
      const candidate = byId.get(id);
      if (candidate && !isTerminalStepKind(candidate.stepKind)) pending.push(...(candidate.allowedNextStepIds ?? []));
    }
    return false;
  }
}
