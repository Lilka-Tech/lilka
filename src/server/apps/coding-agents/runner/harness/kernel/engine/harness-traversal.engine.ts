import { buildProtocolNudgeUserMessage } from '@/server/lilka/messages/domain/services/agency-orchestration-operational';
import { resolveSendTaskTargetStepId } from '@/server/lilka/messages/domain/services/send-task-route-validation';
import type { AgencyCompletionMode } from '@/server/lilka/tasks/domain/types/task.types';
import type { ExecutableAgencyStep } from '@/server/lilka/tasks/domain/use-cases/types';
import {
  AGENCY_FAIL_STEP_NAME,
  AGENCY_FINAL_STEP_NAME,
  type AgencyOutcomeLabel,
  isAgencyOutcomeLabel,
} from '@/server/shared/constants/agency-final-step.constants';
import { isFailStepKind, isFinalStepKind, isHumanGateStepKind, isQualityGateStepKind, isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { appendQualityGateBypassSummary, buildQualityGateBypassInput, buildQualityGateRetryInput, evaluateQualityGate } from './quality-gate';
import { parseSendTasksFromModelOutput } from './send-task-parser';
import { resolveFailStepId, resolveFinalStepId } from './terminal-steps';
import type { HarnessAgentStepExecutor, HarnessTraversalResult, HarnessTraversalRuntime, HarnessTraversalTraceEntry, PendingStepRoute } from './types';

const MAX_VISITS_PER_STEP = 5;

export type HarnessTraversalEngineInput = {
  runtime: HarnessTraversalRuntime;
  steps: ExecutableAgencyStep[];
  initialInput: string;
  systemPrompt: string;
  entryStepId: string;
  executeAgentStep: HarnessAgentStepExecutor;
  supportsParallel?: boolean;
  supportsSubAgency?: boolean;
};

export async function executeHarnessAgencySequence(input: HarnessTraversalEngineInput): Promise<HarnessTraversalResult> {
  const { runtime, steps, initialInput, systemPrompt, entryStepId, executeAgentStep } = input;
  const finalStepId = resolveFinalStepId(steps);
  const failStepId = resolveFailStepId(steps);
  const trace: HarnessTraversalTraceEntry[] = [];
  const qualityGateBypasses: import('@/server/lilka/tasks/domain/use-cases/types').QualityGateBypass[] = [];
  let currentInput = initialInput;
  let stepIndex = resolveInitialStepIndex(steps, entryStepId);
  let pendingFinalLabel: AgencyOutcomeLabel | undefined;
  const pendingRoutes: PendingStepRoute[] = [];
  const visitCounts = new Map<string, number>();
  const nudgedAttempts = new Set<string>();

  while (stepIndex >= 0 && stepIndex < steps.length) {
    if (runtime.abortSignal.aborted) throw new Error('Harness runtime execution aborted');
    const step = steps[stepIndex];

    if (isHumanGateStepKind(step.stepKind)) {
      throw new Error(`Human gate station "${step.name}" is not supported in cloud harness traversal yet.`);
    }
    if (step.parallelChildren?.length && !input.supportsParallel) {
      throw new Error(`Parallel step "${step.name}" is not supported in cloud harness traversal yet.`);
    }
    if (step.subAgency?.id && !input.supportsSubAgency) {
      throw new Error(`Sub-agency step "${step.name}" is not supported in cloud harness traversal yet.`);
    }

    const visits = (visitCounts.get(step.id) ?? 0) + 1;
    visitCounts.set(step.id, visits);
    if (visits > MAX_VISITS_PER_STEP && !isTerminalStepKind(step.stepKind)) {
      if (failStepId) {
        currentInput = `Step "${step.name}" was visited ${visits} times, exceeding the maximum of ${MAX_VISITS_PER_STEP}. Possible infinite loop detected.`;
        pendingFinalLabel = 'falha';
        stepIndex = steps.findIndex((candidate) => candidate.id === failStepId);
        continue;
      }
      throw new Error(`Step "${step.name}" visited ${visits} times. Possible infinite loop.`);
    }

    const routeLabel = isTerminalStepKind(step.stepKind) ? pendingFinalLabel : undefined;
    pendingFinalLabel = undefined;
    const destinations = step.allowedNextStepIds ?? [];
    step.terminalCapable =
      !isTerminalStepKind(step.stepKind) && (destinations.length === 0 || destinations.every((id) => id === finalStepId || id === failStepId));
    const completionMode = resolveCompletionMode(step, runtime, finalStepId, failStepId);

    if (isFinalStepKind(step.stepKind) || isFailStepKind(step.stepKind)) {
      const attempt = nextAttempt(runtime, step.id);
      await markStepRunning(runtime, step, currentInput, attempt);
      await runtime.onStepStart?.(step, attempt);
      const label = routeLabel ?? (isFailStepKind(step.stepKind) ? 'falha' : 'concluído');
      const output = `[${label}] ${currentInput}`;
      await completeStep(runtime, step, currentInput, output, attempt);
      trace.push({ stepId: step.id, attempt, status: 'completed' });
      await runtime.checkpoint?.(step.id, { input: currentInput, output, attempt, status: 'completed', label });
      return { output: currentInput, trace, bypasses: qualityGateBypasses, taskOutcome: { label, output: currentInput } };
    }

    const result = await executeAgentStepWithRepeats({
      runtime,
      step,
      input: currentInput,
      systemPrompt,
      executeAgentStep,
      completionMode,
      trace,
    });

    if (isQualityGateStepKind(step.stepKind) && !result.sendTasks?.length) {
      const gateResult = evaluateQualityGate(result.output);
      await runtime.onQualityGate?.(step, gateResult, result.attempt);
      if (!gateResult.passed) {
        const maxRetries = Math.max(1, (step.maxRetries ?? 0) + 1);
        if (result.attempt < maxRetries) {
          currentInput = buildQualityGateRetryInput(gateResult.feedback, result.output);
          stepIndex = resolveQualityGateRetryIndex(steps, stepIndex, step);
          continue;
        }
        qualityGateBypasses.push({
          stepName: step.name,
          attempt: result.attempt,
          maxRetries,
          feedback: gateResult.feedback,
        });
        currentInput = buildQualityGateBypassInput(gateResult.feedback, result.output, step.name, result.attempt, maxRetries);
      }
    }

    if (result.sendTasks?.length) {
      const validRoutes = resolveValidSendTaskRoutes({
        steps,
        step,
        sendTasks: result.sendTasks,
        finalStepId,
        failStepId,
        completionMode,
        collaborationProtocolVersion: runtime.collaborationProtocolVersion,
      });
      if (validRoutes.length === 0) {
        if (failStepId) {
          currentInput = `Agent in step "${step.name}" attempted routing via send_task but all targets were invalid or unauthorized.`;
          pendingFinalLabel = 'falha';
          stepIndex = steps.findIndex((candidate) => candidate.id === failStepId);
          continue;
        }
        throw new Error(`Agent requested routing via send_task from step "${step.name}", but no valid target step could be resolved.`);
      }
      pendingRoutes.unshift(...validRoutes.slice(1));
      const nextRoute = validRoutes[0];
      const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
      if (targetIndex < 0) throw new Error(`Agent routed to step "${nextRoute.targetStepId}", but that step is not executable in this agency run.`);
      currentInput = nextRoute.input;
      pendingFinalLabel = nextRoute.label;
      stepIndex = targetIndex;
      continue;
    }

    if (!isTerminalStepKind(step.stepKind) && !isQualityGateStepKind(step.stepKind)) {
      const nudgeKey = `${step.id}:${result.attempt}`;
      if (!nudgedAttempts.has(nudgeKey)) {
        nudgedAttempts.add(nudgeKey);
        const nudgeResult = await executeAgentStep({
          runtime,
          step,
          promptInput: buildProtocolNudgeUserMessage({
            completionMode,
            workOutput: result.output,
            allowedDestinations: step.allowedNextStepIds,
          }),
          forceSendTaskHandoff: true,
          completionMode,
          systemPrompt,
        });
        const nudgeRoutes = resolveValidSendTaskRoutes({
          steps,
          step,
          sendTasks: parseSendTasks(nudgeResult),
          finalStepId,
          failStepId,
          completionMode,
          collaborationProtocolVersion: runtime.collaborationProtocolVersion,
        });
        if (nudgeRoutes.length > 0) {
          pendingRoutes.unshift(...nudgeRoutes.slice(1));
          const nextRoute = nudgeRoutes[0];
          const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
          if (targetIndex >= 0) {
            currentInput = nextRoute.input;
            pendingFinalLabel = nextRoute.label;
            stepIndex = targetIndex;
            continue;
          }
        }
      }
      if (failStepId) {
        currentInput = `Agent in step "${step.name}" did not use send_task to indicate the next step after being explicitly reminded.`;
        pendingFinalLabel = 'falha';
        stepIndex = steps.findIndex((candidate) => candidate.id === failStepId);
        continue;
      }
      throw new Error(`Step "${step.name}" completed without calling send_task. Every agent must use send_task to route the task forward.`);
    }

    if (isQualityGateStepKind(step.stepKind)) {
      const gateDestinations = (step.allowedNextStepIds ?? []).filter((id) => !isQualityGateFeedbackTarget(steps, id, step.id));
      if (gateDestinations.length !== 1) throw new Error(`Quality gate "${step.name}" must have exactly one next step.`);
      const nextIndex = steps.findIndex((candidate) => candidate.id === gateDestinations[0]);
      if (nextIndex < 0) throw new Error(`Quality gate "${step.name}" targets a step outside this agency.`);
      if (gateDestinations[0] === finalStepId) pendingFinalLabel = 'concluído';
      if (gateDestinations[0] === failStepId) pendingFinalLabel = 'falha';
      stepIndex = nextIndex;
      continue;
    }

    if (pendingRoutes.length > 0) {
      const nextRoute = pendingRoutes.shift();
      if (!nextRoute) break;
      const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
      if (targetIndex < 0) throw new Error(`Agent routed to step "${nextRoute.targetStepId}", but that step is not executable in this agency run.`);
      currentInput = nextRoute.input;
      pendingFinalLabel = nextRoute.label;
      stepIndex = targetIndex;
      continue;
    }

    break;
  }

  return {
    output: appendQualityGateBypassSummary(currentInput, qualityGateBypasses),
    trace,
    bypasses: qualityGateBypasses,
  };
}

export async function executeHarnessAgentSnapshot(input: {
  runtime: HarnessTraversalRuntime;
  step: ExecutableAgencyStep;
  promptInput: string;
  systemPrompt: string;
  executeAgentStep: HarnessAgentStepExecutor;
}): Promise<HarnessTraversalResult> {
  const trace: HarnessTraversalTraceEntry[] = [];
  const attempt = nextAttempt(input.runtime, input.step.id);
  await markStepRunning(input.runtime, input.step, input.promptInput, attempt);
  await input.runtime.onStepStart?.(input.step, attempt);
  const result = await input.executeAgentStep({
    runtime: input.runtime,
    step: input.step,
    promptInput: input.promptInput,
    completionMode: 'handoff',
    systemPrompt: input.systemPrompt,
  });
  accumulateUsage(input.runtime, result.usage);
  await completeStep(input.runtime, input.step, input.promptInput, result.output, attempt);
  trace.push({ stepId: input.step.id, attempt, usage: result.usage, status: 'completed' });
  await input.runtime.checkpoint?.(input.step.id, { input: input.promptInput, output: result.output, attempt, status: 'completed' });
  return { output: result.output, trace, bypasses: [] };
}

async function executeAgentStepWithRepeats(input: {
  runtime: HarnessTraversalRuntime;
  step: ExecutableAgencyStep;
  input: string;
  systemPrompt: string;
  executeAgentStep: HarnessAgentStepExecutor;
  completionMode: AgencyCompletionMode;
  trace: HarnessTraversalTraceEntry[];
}): Promise<{
  output: string;
  attempt: number;
  sendTasks?: Array<{ instruction: string; targetStepId?: string | null; label?: AgencyOutcomeLabel | null }>;
}> {
  const repeatCount = Math.max(1, input.step.numberOfReexecutions ?? 1);
  let currentInput = input.input;
  let lastAttempt = 0;
  let sendTasks: Array<{ instruction: string; targetStepId?: string | null; label?: AgencyOutcomeLabel | null }> | undefined;

  for (let repeat = 0; repeat < repeatCount; repeat += 1) {
    if (input.runtime.abortSignal.aborted) throw new Error('Harness runtime execution aborted');
    const attempt = nextAttempt(input.runtime, input.step.id);
    lastAttempt = attempt;
    await markStepRunning(input.runtime, input.step, currentInput, attempt);
    await input.runtime.onStepStart?.(input.step, attempt);
    try {
      const result = await input.executeAgentStep({
        runtime: input.runtime,
        step: input.step,
        promptInput: currentInput,
        completionMode: input.completionMode,
        systemPrompt: input.systemPrompt,
      });
      accumulateUsage(input.runtime, result.usage);
      const qualityPassed = !isQualityGateStepKind(input.step.stepKind) || evaluateQualityGate(result.output).passed;
      input.trace.push({
        stepId: input.step.id,
        attempt,
        usage: result.usage,
        qualityPassed,
        status: 'completed',
      });
      await completeStep(input.runtime, input.step, currentInput, result.output, attempt);
      await input.runtime.checkpoint?.(input.step.id, {
        input: currentInput,
        output: result.output,
        attempt,
        status: 'completed',
        qualityPassed,
      });
      currentInput = result.output;
      sendTasks = result.sendTasks ?? parseSendTasks(result);
    } catch (error) {
      input.trace.push({ stepId: input.step.id, attempt, status: 'failed' });
      await input.runtime.onStepFailed?.(input.step, attempt, error);
      throw error;
    }
  }

  return { output: currentInput, attempt: lastAttempt, sendTasks };
}

function parseSendTasks(result: {
  output?: string;
  sendTasks?: Array<{ instruction: string; targetStepId?: string | null; label?: AgencyOutcomeLabel | null }>;
}) {
  if (result.sendTasks?.length) return result.sendTasks;
  if (typeof result.output === 'string') return parseSendTasksFromModelOutput(result.output);
  return undefined;
}

function resolveValidSendTaskRoutes(input: {
  steps: ExecutableAgencyStep[];
  step: ExecutableAgencyStep;
  sendTasks: Array<{ instruction: string; targetStepId?: string | null; label?: AgencyOutcomeLabel | null }> | undefined;
  finalStepId: string | null;
  failStepId: string | null;
  completionMode: AgencyCompletionMode;
  collaborationProtocolVersion: number;
}): PendingStepRoute[] {
  const catalog = input.steps.map((step) => ({ id: step.id, name: step.name }));
  const validRoutes: PendingStepRoute[] = [];
  for (const sendTask of input.sendTasks ?? []) {
    const targetStepId = resolveSendTaskTargetStepId(catalog, sendTask.targetStepId);
    if (!targetStepId) continue;
    if (input.finalStepId && targetStepId === input.finalStepId) {
      const fromTerminalWorkStep = input.completionMode === 'task_terminal' || input.step.terminalCapable;
      if (!fromTerminalWorkStep && input.collaborationProtocolVersion >= 2) continue;
      validRoutes.push({
        targetStepId,
        input: sendTask.instruction,
        label: isAgencyOutcomeLabel(sendTask.label) ? sendTask.label : 'concluído',
      });
      continue;
    }
    if (input.failStepId && targetStepId === input.failStepId) {
      validRoutes.push({
        targetStepId,
        input: sendTask.instruction,
        label: sendTask.label && isAgencyOutcomeLabel(sendTask.label) ? sendTask.label : 'falha',
      });
      continue;
    }
    const allowed = input.step.allowedNextStepIds?.length ? input.step.allowedNextStepIds.includes(targetStepId) : false;
    if (!allowed) continue;
    validRoutes.push({ targetStepId, input: sendTask.instruction });
  }
  return validRoutes;
}

function resolveCompletionMode(
  step: ExecutableAgencyStep,
  runtime: HarnessTraversalRuntime,
  finalStepId: string | null,
  failStepId: string | null,
): AgencyCompletionMode {
  const destinations = step.allowedNextStepIds ?? [];
  const terminalCapable =
    !isTerminalStepKind(step.stepKind) && (destinations.length === 0 || destinations.every((id) => id === finalStepId || id === failStepId));
  if (terminalCapable) return runtime.agencyStack.length > 1 ? 'subagency_terminal' : 'task_terminal';
  return 'handoff';
}

function resolveInitialStepIndex(steps: ExecutableAgencyStep[], initialStepId: string): number {
  const index = steps.findIndex((step) => step.id === initialStepId);
  if (index < 0) throw new Error(`Agency entry step ${initialStepId} is not available for execution.`);
  return index;
}

function resolveQualityGateRetryIndex(steps: ExecutableAgencyStep[], stepIndex: number, step: ExecutableAgencyStep): number {
  const retryId = (step.allowedNextStepIds ?? []).find((id) => isQualityGateFeedbackTarget(steps, id, step.id));
  return retryId ? steps.findIndex((candidate) => candidate.id === retryId) : stepIndex;
}

function isQualityGateFeedbackTarget(steps: ExecutableAgencyStep[], targetId: string, gateId: string): boolean {
  const byId = new Map(steps.map((candidate) => [candidate.id, candidate]));
  const pending = [targetId];
  const visited = new Set<string>();
  while (pending.length) {
    const id = pending.pop();
    if (!id) break;
    if (id === gateId) return true;
    if (visited.has(id)) continue;
    visited.add(id);
    const candidate = byId.get(id);
    if (candidate && !isTerminalStepKind(candidate.stepKind)) pending.push(...(candidate.allowedNextStepIds ?? []));
  }
  return false;
}

function nextAttempt(runtime: HarnessTraversalRuntime, stepId: string): number {
  const next = (runtime.attemptsByStep.get(stepId) ?? 0) + 1;
  runtime.attemptsByStep.set(stepId, next);
  return next;
}

async function markStepRunning(runtime: HarnessTraversalRuntime, step: ExecutableAgencyStep, input: string, attempt: number): Promise<void> {
  runtime.stepExecutions.push({
    stepId: step.id,
    stepName: step.name,
    input,
    output: null,
    status: 'running',
    attempt,
    startedAt: new Date().toISOString(),
    validation: { status: 'pending' },
  });
  await runtime.persist({ stepExecutions: runtime.stepExecutions, stepId: step.id });
}

async function completeStep(runtime: HarnessTraversalRuntime, step: ExecutableAgencyStep, input: string, output: string, attempt: number): Promise<void> {
  runtime.completedStepIds.add(step.id);
  const existing = runtime.stepExecutions.find((record) => record.stepId === step.id && (record.attempt ?? 1) === attempt);
  if (existing) {
    existing.output = output;
    existing.status = 'completed';
    existing.completedAt = new Date().toISOString();
  }
  await runtime.persist({ stepExecutions: runtime.stepExecutions, completedStepIds: [...runtime.completedStepIds], stepId: step.id });
  await runtime.onStepComplete?.(step, attempt, input, output);
}

function accumulateUsage(runtime: HarnessTraversalRuntime, usage?: Record<string, number>): void {
  if (!usage) return;
  for (const [key, value] of Object.entries(usage)) {
    if (key.includes('prompt') || key.includes('input')) runtime.usage.tokensIn += value;
    else if (key.includes('completion') || key.includes('output')) runtime.usage.tokensOut += value;
  }
}

export { AGENCY_FAIL_STEP_NAME, AGENCY_FINAL_STEP_NAME };
