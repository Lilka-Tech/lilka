import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ExecutableAgencyStep, ExecutionRuntime, ParallelBranchResult, StepRunResult } from '../../domain/use-cases/types';
import { AgencyContract } from '../contracts/agency.contract';
import { MessageContract } from '../contracts/message.contract';
import { isTaskCancelledError } from '../errors/task-cancelled.error';
import { TaskRepository } from '../repositories/task.repository';
import { QualityGateEvaluator } from './quality-gate-evaluator.service';
import { StepPreparationService } from './step-preparation.service';
import { StepStateManager } from './step-state-manager.service';
import { TaskCancellationHandler } from './task-cancellation-handler.service';
import { TaskLiveEventService } from './task-live-event.service';
import { TaskProgressPublisher } from './task-progress-publisher.service';
import { accumulateStepUsage } from './task-usage.helper';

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
    private readonly taskRepository: TaskRepository,
    private readonly liveEvents: TaskLiveEventService,
    @InjectPinoLogger(TaskStepTraversalService.name)
    private readonly logger: PinoLogger,
  ) {}

  async executePlannedStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    if (step.parallelChildren?.length) return this.executeParallelStep(runtime, input, step);
    if (step.subAgency?.id) return this.executeSubAgencyStep(runtime, input, step);
    if (step.agent?.id) return this.executeAgentStepWithRepeats(runtime, input, step);
    throw new Error(`Step "${step.name}" has no executable agent, sub-agency, or parallel children.`);
  }

  private async executeParallelStep(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const attempt = this.nextAttempt(runtime, step.id);
    this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
    const children = [...(step.parallelChildren ?? [])].filter((child) => this.prep.isExecutableStep(child)).sort((a, b) => a.order - b.order);
    try {
      const results = await Promise.all(children.map((child) => this.executeParallelChild(runtime, input, child)));
      const failed = this.firstParallelFailure(results);
      if (failed) throw failed.error;
      const output = this.prep.combineParallelOutputs(step, results);
      await this.state.completeStep(runtime, step, input, output, attempt);
      return { output, attempt };
    } catch (error) {
      if (isTaskCancelledError(error)) throw error;
      await this.state.failStep(runtime, step, input, attempt, error);
      throw error;
    }
  }

  private async executeParallelChild(runtime: ExecutionRuntime, input: string, child: ExecutableAgencyStep): Promise<ParallelBranchResult> {
    const childRuntime: ExecutionRuntime = { ...runtime, agencyStack: [...runtime.agencyStack] };
    try {
      return { ok: true, step: child, output: (await this.executePlannedStep(childRuntime, input, child)).output };
    } catch (error) {
      runtime.abortTask();
      return { ok: false, step: child, error };
    }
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
    if (!subAgencyId) throw new Error(`Step "${step.name}" has no sub-agency configured.`);
    if (runtime.agencyStack.includes(subAgencyId)) throw new Error(`Sub-agency cycle detected while executing "${step.name}".`);

    const attempt = this.nextAttempt(runtime, step.id);
    this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);

    try {
      const agency = await this.agencyService.queryAgencyById(subAgencyId);
      if (!agency) throw new Error(`Sub-agency ${subAgencyId} not found`);
      const subSteps = this.prep.rootExecutableSteps(this.prep.prepareExecutableSteps(agency.steps ?? []));
      runtime.agencyStack.push(subAgencyId);
      const { output, bypasses } = await this.executeStepSequence(runtime, subSteps, input);
      runtime.agencyStack.pop();
      const finalOutput = this.qualityGateEvaluator.appendBypassSummary(output, bypasses);
      await this.state.completeStep(runtime, step, input, finalOutput, attempt);
      return { output: finalOutput, attempt };
    } catch (error) {
      if (runtime.agencyStack.at(-1) === subAgencyId) runtime.agencyStack.pop();
      if (isTaskCancelledError(error)) throw error;
      await this.state.failStep(runtime, step, input, attempt, error);
      throw error;
    }
  }

  private async executeAgentStepWithRepeats(runtime: ExecutionRuntime, input: string, step: ExecutableAgencyStep): Promise<StepRunResult> {
    const repeatCount = this.prep.executionCount(step);
    let currentInput = input;
    let lastAttempt = 0;
    let sendTasks: Array<{ instruction: string; targetStepId?: string | null }> | undefined;

    for (let repeat = 0; repeat < repeatCount; repeat += 1) {
      await this.cancellationHandler.throwIfCancelled(runtime.task.id, runtime.abortSignal);
      const attempt = this.nextAttempt(runtime, step.id);
      lastAttempt = attempt;
      this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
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
        );
        await this.state.completeStep(runtime, step, currentInput, result.output, attempt);
        currentInput = result.output;
        sendTasks = result.sendTasks;
      } catch (error) {
        if (isTaskCancelledError(error)) throw error;
        await this.state.failStep(runtime, step, currentInput, attempt, error);
        throw error;
      }
    }

    return { output: currentInput, attempt: lastAttempt, sendTasks };
  }

  async executeAgentStep(
    taskId: string,
    input: string,
    step: ExecutableAgencyStep,
    usage: { tokensIn: number; tokensOut: number; costUsd: number | null },
    abortSignal: AbortSignal,
    inputSource: 'user-input' | 'previous-step-output' = 'previous-step-output',
    context?: { currentPath?: string },
    attachments?: { path: string; mimeType?: string }[],
  ): Promise<{ output: string; sendTasks?: Array<{ instruction: string; targetStepId?: string | null }> }> {
    if (!step.agent?.id) throw new Error(`Step "${step.name}" has no agent configured.`);
    const result = await this.cancellationHandler.promiseWithAbort(
      this.messageService.generateStepMessage({
        taskId,
        stepId: step.id,
        input,
        inputSource,
        context,
        attachments,
        abortSignal,
      }),
      taskId,
      abortSignal,
    );
    this.cancellationHandler.throwIfCancelled(taskId, abortSignal);
    accumulateStepUsage(result.usage, usage);
    return { output: result.output, sendTasks: result.sendTasks };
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
  ): Promise<{ output: string; bypasses: import('../../domain/use-cases/types').QualityGateBypass[]; routedToChildTasks: boolean }> {
    const qualityGateBypasses: import('../../domain/use-cases/types').QualityGateBypass[] = [];
    let currentInput = initialInput;
    let stepIndex = 0;
    let routedToChildTasks = false;

    while (stepIndex < steps.length) {
      const step = steps[stepIndex];
      await this.cancellationHandler.throwIfCancelled(runtime.task.id, runtime.abortSignal);
      const result = await this.executePlannedStep(runtime, currentInput, step);
      currentInput = result.output;

      if (!result.sendTasks?.length && this.isQualityGateStep(step)) {
        const gateResult = this.qualityGateEvaluator.evaluate(result.output);
        await this.state.markQualityGateValidation(runtime, step, result.attempt, gateResult.passed, gateResult.feedback);
        this.progressPublisher.publishQualityGateResult(runtime.task.id, step, gateResult, result.attempt);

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
        let childTasksCreated = 0;

        for (const sendTask of result.sendTasks) {
          let targetStepId = sendTask.targetStepId;

          // If no targetStepId, follow the default sequential logic: point to the very next step
          if (!targetStepId) {
            targetStepId = steps[stepIndex + 1]?.id;
          }

          if (!targetStepId) {
            this.logger.warn(`send_task from step "${step.name}" has no target step and no sequential fallback.`);
            continue;
          }

          // Validate if the targetStepId is in the allowedNextStepIds
          // If allowedNextStepIds is empty, we assume it's legacy or open and allow the default sequential step
          const allowed = step.allowedNextStepIds?.length > 0 ? step.allowedNextStepIds.includes(targetStepId) : true;

          if (!allowed) {
            this.logger.warn(`Agent tried to route to unauthorized step ${targetStepId}. Route blocked.`);
            continue;
          }

          const childTask = await this.taskRepository.create({
            type: runtime.task.type,
            agencyId: runtime.task.agencyId ?? undefined,
            agentId: runtime.task.agentId ?? undefined,
            userProfileId: runtime.task.userProfileId ?? undefined,
            dependsOnTaskId: runtime.task.id,
            startStepId: targetStepId,
            targetStepId: runtime.task.targetStepId,
            input: sendTask.instruction,
          });
          if (childTask) {
            this.liveEvents.publishTask(childTask);
            // Publish on parent stream so the kanban subscription picks up the new child
            this.liveEvents.publish(runtime.task.id, {
              source: 'task',
              kind: 'task.updated',
              type: 'task-updated',
              taskId: childTask.id,
              status: childTask.status,
              task: childTask,
            });
          }
          childTasksCreated += 1;
        }

        if (childTasksCreated === 0) {
          throw new Error(`Agent requested routing via send_task from step "${step.name}", but no valid child task could be created.`);
        }

        routedToChildTasks = true;
        break;
      }

      stepIndex += 1;
    }
    return { output: currentInput, bypasses: qualityGateBypasses, routedToChildTasks };
  }

  private isQualityGateStep(step: ExecutableAgencyStep): boolean {
    const signals = [step.name, step.description, step.agent?.name].filter(Boolean).join(' ').toLowerCase();
    return /\b(qa|quality gate|review|reviewer)\b/.test(signals) || /valida(?:r|ção|cao)|aprova(?:r|ção|cao)|reprova(?:r|do|ção|cao)/i.test(signals);
  }

  private resolveQualityGateRetryIndex(steps: ExecutableAgencyStep[], stepIndex: number, step: ExecutableAgencyStep): number {
    const allowedPrevious = (step.allowedNextStepIds ?? [])
      .map((stepId) => steps.findIndex((candidate) => candidate.id === stepId))
      .filter((index) => index >= 0 && index < stepIndex)
      .sort((left, right) => left - right);

    return allowedPrevious.at(0) ?? Math.max(0, stepIndex - 1);
  }
}
