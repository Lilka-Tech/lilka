import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { buildProtocolNudgeUserMessage } from '@/server/lilka/messages/domain/services/agency-orchestration-operational';
import {
  MIN_TERMINAL_WALKTHROUGH_CHARS,
  normalizeAgencyOutcomeLabel,
  resolveSendTaskTargetStepId as resolveNamedSendTaskTargetStepId,
} from '@/server/lilka/messages/domain/services/send-task-route-validation';
import { AgencyFinalStepService } from '@/server/lilka/steps/domain/services/agency-final-step.service';
import { AGENCY_FAIL_STEP_NAME, AGENCY_FINAL_STEP_NAME, type AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { isFailStepKind, isFinalStepKind, isHumanGateStepKind, isQualityGateStepKind, isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import type { UUID } from '@/server/shared/types/uuid';
import type { ExecutableAgencyStep, ExecutionRuntime, ParallelBranchResult, QualityGateBypass, StepRunResult } from '../../domain/use-cases/types';
import { AgencyContract } from '../contracts/agency.contract';
import { MessageContract } from '../contracts/message.contract';
import { isTaskCancelledError } from '../errors/task-cancelled.error';
import type {
  LineTopologyStepSummary,
  PendingHumanGateDestination,
  PendingHumanGateHandoff,
  PendingHumanGateState,
  SendTaskHandoff,
  StepExecutionRecord,
  TaskStepMessageInput,
  TaskTerminalOutcome,
} from '../types/task.types';
import { QualityGateEvaluator } from './quality-gate-evaluator.service';
import { appendEvidenceBlocks, collectWorkspaceEvidence, executeStationPreCheck, formatPreviousStationHandoff } from './station-handoff-evidence.helper';
import { StepPreparationService } from './step-preparation.service';
import { StepStateManager } from './step-state-manager.service';
import { TaskCancellationHandler } from './task-cancellation-handler.service';
import { resolveExecutionCheckpoint } from './task-execution-checkpoint.service';
import { TaskProgressPublisher } from './task-progress-publisher.service';
import { accumulateStepUsage } from './task-usage.helper';

type PendingStepRoute = {
  targetStepId: string;
  input: string;
  instruction?: string;
  label?: AgencyOutcomeLabel;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  walkthrough?: string | null;
};

type StepOrientationMetadata = {
  taskTitle?: string | null;
  entryStepId?: string | null;
  lineTopologySteps?: LineTopologyStepSummary[];
  handoffArtifacts?: readonly string[] | null;
  continuousLoop?: boolean;
};

type HumanGateExecutionContext = {
  steps: ExecutableAgencyStep[];
  stepDistances: Map<string, number>;
  finalStepId: string | null;
  failStepId: string | null;
  continuousLoop?: boolean;
  incomingHandoff: Omit<PendingHumanGateHandoff, 'rawInput'> | null;
};

function withStepHandoffArtifacts(orientation: StepOrientationMetadata, handoffArtifacts: readonly string[] | null | undefined): StepOrientationMetadata {
  return handoffArtifacts?.length ? { ...orientation, handoffArtifacts } : orientation;
}

type QualityGateFailureResolution =
  | { action: 'retry'; nextStepIndex: number; nextInput: string }
  | { action: 'bypass'; nextInput: string }
  | { action: 'fail_step'; nextStepIndex: number; nextInput: string };

const MAX_SYNTHESIZED_HIGHLIGHT_CHARS = 240;

const RAW_TOOL_MARKUP_RE =
  /<\s*(?:tool[\s_]*calls?|function[\s_]*calls?|execute_tools|send_task|create_task|function_results|invoke|｜DSML｜invoke|result)\b|<\s*function\s*=|<\s*parameter(?:\s*=|\s+name\s*=)/i;

const HOOK_BLOCKED_ERROR_RE = /HOOK_BLOCKED|LOOP GUARD BLOCKED|blocked by (?:a |lifecycle )?hook/i;

function containsRawToolMarkup(text: string): boolean {
  return RAW_TOOL_MARKUP_RE.test(text);
}

function isHookBlockedMessage(value: string | null | undefined): boolean {
  return typeof value === 'string' && HOOK_BLOCKED_ERROR_RE.test(value);
}

function buildTerminalQualityGateWalkthroughNudge(feedback: string): string {
  const preview = feedback.trim().slice(0, 600);
  return [
    `Your approval verdict was accepted, but completing this Line requires a substantive "walkthrough" field (>= ${MIN_TERMINAL_WALKTHROUGH_CHARS} characters).`,
    preview ? `Approved feedback preview:\n${preview}` : '',
    'Reply strictly with the approval JSON object including "status": "approved", "feedback", and a detailed "walkthrough" covering:',
    '- Delivered changes/artifacts (files created or modified)',
    '- Tests and validations executed with real outcomes',
    '- Requirements and constraints verified',
    '- Any caveats or follow-ups',
    '```json',
    '{ "status": "approved", "feedback": "<concise approval summary>", "walkthrough": "<detailed walkthrough>" }',
    '```',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function compactSingleLineHighlight(value: string, maxChars: number): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

function looksLikeRawJsonObject(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return false;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
  } catch {
    return false;
  }
}

function trimOptionalText(value: string | null | undefined): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || undefined;
}

function selectCompletedUpstreamExecutions(stepExecutions: readonly StepExecutionRecord[], currentStepId: string): StepExecutionRecord[] {
  return stepExecutions.filter((record) => record.status === 'completed' && record.stepId !== currentStepId);
}

function collectWalkthroughArtifacts(records: readonly StepExecutionRecord[]): string[] {
  const seen = new Set<string>();
  for (const record of records) {
    for (const artifact of record.artifacts ?? []) {
      const trimmed = trimOptionalText(artifact);
      if (trimmed) seen.add(trimmed);
    }
  }
  return [...seen];
}

function collectWalkthroughVerifications(records: readonly StepExecutionRecord[]): string[] {
  const items: string[] = [];
  for (const record of records) {
    const verification = trimOptionalText(record.verification);
    if (verification) items.push(`${record.stepName}: ${compactSingleLineHighlight(verification, MAX_SYNTHESIZED_HIGHLIGHT_CHARS)}`);
  }
  return items;
}

function extractWalkthroughHighlightNote(record: StepExecutionRecord): string | undefined {
  const observations = trimOptionalText(record.observations);
  if (observations) return observations;
  const output = trimOptionalText(record.output);
  return output && !looksLikeRawJsonObject(output) ? output : undefined;
}

function collectWalkthroughHighlights(records: readonly StepExecutionRecord[]): string[] {
  const items: string[] = [];
  for (const record of records) {
    const note = extractWalkthroughHighlightNote(record);
    if (note) items.push(`${record.stepName}: ${compactSingleLineHighlight(note, MAX_SYNTHESIZED_HIGHLIGHT_CHARS)}`);
  }
  return items;
}

function formatBulletSection(title: string, items: readonly string[]): string | null {
  return items.length > 0 ? `${title}:\n${items.map((item) => `- ${item}`).join('\n')}` : null;
}

function extractCleanFeedback(feedback: string): string {
  const trimmed = feedback.trim();
  return trimmed && !looksLikeRawJsonObject(trimmed) ? trimmed : '';
}

function buildSynthesizedWalkthroughText(records: readonly StepExecutionRecord[], feedback: string): string {
  const cleanFeedback = extractCleanFeedback(feedback);
  const sections = [
    cleanFeedback ? `Approval summary: ${cleanFeedback}` : null,
    formatBulletSection('Delivered artifacts', collectWalkthroughArtifacts(records)),
    formatBulletSection('Verifications', collectWalkthroughVerifications(records)),
    formatBulletSection('Completed stations', collectWalkthroughHighlights(records)),
  ].filter((section): section is string => Boolean(section));

  const combined = sections.join('\n\n').trim();
  if (combined.length >= MIN_TERMINAL_WALKTHROUGH_CHARS) return combined;
  return cleanFeedback ? `Approved at quality gate: ${cleanFeedback}` : 'Line completed and approved at quality gate.';
}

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

  async executePlannedStep(
    runtime: ExecutionRuntime,
    input: string,
    step: ExecutableAgencyStep,
    routeLabel?: AgencyOutcomeLabel,
    orientation?: StepOrientationMetadata,
    routeWalkthrough?: string | null,
    humanGateContext?: HumanGateExecutionContext,
  ): Promise<StepRunResult> {
    if (isFinalStepKind(step.stepKind)) return this.executeTerminalStep(runtime, input, step, routeLabel ?? 'concluído', routeWalkthrough);
    if (isFailStepKind(step.stepKind)) return this.executeTerminalStep(runtime, input, step, routeLabel ?? 'falha', routeWalkthrough);
    if (isHumanGateStepKind(step.stepKind)) {
      return this.executeHumanGateStep(runtime, input, step, orientation, humanGateContext);
    }
    if (step.parallelChildren?.length) {
      if (step.agent?.id || step.subAgency?.id) return this.executeStepThenParallelChildren(runtime, input, step, orientation);
      return this.executeParallelStep(runtime, input, step, orientation);
    }
    if (step.subAgency?.id) return this.executeSubAgencyStep(runtime, input, step);
    if (step.agent?.id) return this.executeAgentStepWithRepeats(runtime, input, step, orientation);
    throw new Error(`Station "${step.name}" has no executable agent, sub-line, or parallel children.`);
  }

  private async executeHumanGateStep(
    runtime: ExecutionRuntime,
    input: string,
    step: ExecutableAgencyStep,
    orientation?: StepOrientationMetadata,
    context?: HumanGateExecutionContext,
  ): Promise<StepRunResult> {
    const attempt = this.nextAttempt(runtime, step.id);
    const visitId = crypto.randomUUID();
    const isDownstream = runtime.completedStepIds.size > 0;
    const stepInput = await this.prepareStationEvidenceInput(runtime, step, input, isDownstream, orientation?.handoffArtifacts);
    await this.state.markStepWaitingHuman(runtime, step, stepInput, attempt, visitId);

    const steps = context?.steps ?? [];
    const stepDistances = context?.stepDistances ?? new Map<string, number>();
    const finalStepId = context?.continuousLoop ? null : (context?.finalStepId ?? null);
    const failStepId = context?.failStepId ?? null;
    const destinations = this.buildHumanGateDestinations(step, steps, stepDistances, finalStepId, failStepId);
    const canApproveTerminal = Boolean(finalStepId && !this.isInsideSubAgency(runtime) && destinations.some((dest) => dest.id === finalStepId));
    const suggestedWalkthrough = canApproveTerminal
      ? this.synthesizeTerminalWalkthrough(
          runtime.stepExecutions,
          step.id,
          context?.incomingHandoff?.observations ?? context?.incomingHandoff?.instruction ?? '',
        )
      : null;

    const incoming = context?.incomingHandoff;
    const pausedAtHumanGate: PendingHumanGateState = {
      stepId: step.id,
      stepName: step.name,
      stepDescription: step.description ?? null,
      visitId,
      attempt,
      agencyId: step.agencyId ?? runtime.agencyStack.at(-1) ?? runtime.task.agencyId ?? '',
      invocationPath: runtime.invocationPath.map((scope) => ({ ...scope })),
      completionMode: step.completionMode ?? 'handoff',
      allowedNextStepIds: [...(step.allowedNextStepIds ?? [])],
      finalStepId,
      failStepId,
      destinations,
      receivedHandoff: {
        fromStepId: incoming?.fromStepId ?? null,
        fromStationName: incoming?.fromStationName ?? null,
        instruction: incoming?.instruction ?? input,
        observations: incoming?.observations ?? null,
        artifacts: incoming?.artifacts ? [...incoming.artifacts] : null,
        verification: incoming?.verification ?? null,
        rawInput: stepInput,
      },
      suggestedWalkthrough,
      pausedAt: new Date().toISOString(),
    };

    return { output: '', attempt, stepVisitId: visitId, pausedAtHumanGate };
  }

  private buildHumanGateDestinations(
    step: ExecutableAgencyStep,
    steps: ExecutableAgencyStep[],
    stepDistances: Map<string, number>,
    finalStepId: string | null,
    failStepId: string | null,
  ): PendingHumanGateDestination[] {
    const byId = new Map(steps.map((candidate) => [candidate.id, candidate]));
    let candidateIds = [...(step.allowedNextStepIds ?? [])];
    if (candidateIds.length === 0) {
      if (step.completionMode === 'task_terminal' || step.completionMode === 'subagency_terminal') {
        candidateIds = [finalStepId, failStepId].filter((id): id is string => Boolean(id));
      } else {
        candidateIds = steps.filter((candidate) => candidate.id !== step.id && !isTerminalStepKind(candidate.stepKind)).map((candidate) => candidate.id);
        if (candidateIds.length === 0) {
          candidateIds = [finalStepId, failStepId].filter((id): id is string => Boolean(id));
        }
      }
    }
    const currentDist = stepDistances.get(step.id);
    const seen = new Set<string>();
    const destinations: PendingHumanGateDestination[] = [];
    for (const id of candidateIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const target = byId.get(id);
      const isFinal = id === finalStepId || isFinalStepKind(target?.stepKind);
      const isFail = id === failStepId || isFailStepKind(target?.stepKind);
      const isTerminal = isFinal || isFail || isTerminalStepKind(target?.stepKind);
      const targetDist = stepDistances.get(id);
      const isReturn = !isTerminal && currentDist !== undefined && targetDist !== undefined && targetDist <= currentDist;
      const stepKind = target?.stepKind ?? (isFinal ? 'final' : isFail ? 'fail' : 'normal');
      const name = target?.name ?? (isFinal ? AGENCY_FINAL_STEP_NAME : isFail ? AGENCY_FAIL_STEP_NAME : id);
      destinations.push({
        id,
        name,
        description: target?.description ?? null,
        stepKind,
        agentName: isHumanGateStepKind(stepKind) ? 'Human Reviewer' : (target?.agent?.name ?? target?.subAgency?.name ?? null),
        isReturn,
        isTerminal,
      });
    }
    return destinations;
  }

  private async executeParallelStep(
    runtime: ExecutionRuntime,
    input: string,
    step: ExecutableAgencyStep,
    orientation?: StepOrientationMetadata,
  ): Promise<StepRunResult> {
    const attempt = this.nextAttempt(runtime, step.id);
    await this.state.markStepRunning(runtime, step, input, attempt);
    await this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
    const children = [...(step.parallelChildren ?? [])]
      .filter((child) => this.prep.isExecutableStep(child))
      .sort((left, right) => (left.order ?? 0) - (right.order ?? 0) || left.id.localeCompare(right.id));
    try {
      const results = await this.executeParallelChildren(runtime, input, children, orientation);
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
  private async executeStepThenParallelChildren(
    runtime: ExecutionRuntime,
    input: string,
    step: ExecutableAgencyStep,
    orientation?: StepOrientationMetadata,
  ): Promise<StepRunResult> {
    const sourceResult = step.subAgency?.id
      ? await this.executeSubAgencyStep(runtime, input, step)
      : await this.executeAgentStepWithRepeats(runtime, input, step, orientation);
    if (sourceResult.taskOutcome || sourceResult.subagencyExit) return sourceResult;

    const children = [...(step.parallelChildren ?? [])]
      .filter((child) => this.prep.isExecutableStep(child))
      .sort((left, right) => (left.order ?? 0) - (right.order ?? 0) || left.id.localeCompare(right.id));
    try {
      const results = await this.executeParallelChildren(runtime, sourceResult.output, children, orientation);
      const failed = this.firstParallelFailure(results);
      if (failed) throw failed.error;
      const output = [`Saída de ${step.name}:`, sourceResult.output, this.prep.combineParallelOutputs(step, results)].join('\n\n');
      return { output, attempt: sourceResult.attempt, serverContinuation: this.resolveParallelContinuation(step, output) };
    } catch (error) {
      if (isTaskCancelledError(error)) throw error;
      throw error;
    }
  }

  private async executeParallelChildren(
    runtime: ExecutionRuntime,
    input: string,
    children: ExecutableAgencyStep[],
    orientation?: StepOrientationMetadata,
  ): Promise<ParallelBranchResult[]> {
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
          this.executeParallelChild(runtime, input, child, controllers[index], orientation).then((result) => {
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
    orientation?: StepOrientationMetadata,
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
      const result = await this.executePlannedStep(childRuntime, input, child, undefined, orientation);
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
    const currentDepth = runtime.invocationPath.length;
    const resumingScope =
      runtime.pendingResumeRoute &&
      currentDepth < runtime.pendingResumeRoute.invocationPath.length &&
      runtime.pendingResumeRoute.invocationPath[currentDepth]?.wrapperStepId === step.id
        ? runtime.pendingResumeRoute.invocationPath[currentDepth]
        : null;
    const attempt = resumingScope ? resumingScope.wrapperAttempt : this.nextAttempt(runtime, step.id);
    if (resumingScope) {
      runtime.attemptsByStep.set(step.id, Math.max(runtime.attemptsByStep.get(step.id) ?? 0, attempt));
    }
    const wrapperVisitId = resumingScope ? resumingScope.wrapperVisitId : crypto.randomUUID();
    await this.state.markStepRunning(runtime, step, input, attempt, wrapperVisitId);
    if (!resumingScope) await this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);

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
      runtime.agencyStack.push(subAgencyId);
      runtime.invocationPath.push({
        agencyId: subAgencyId,
        agencyName: agency.name,
        wrapperStepId: step.id,
        wrapperStepName: step.name,
        wrapperVisitId,
        wrapperAttempt: attempt,
      });
      const subCheckpoint = resolveExecutionCheckpoint(subSteps, runtime.stepExecutions, input, {
        entryStepId: subEntryStepId,
        resumeStepId: runtime.task.stepId,
        currentAgencyId: subAgencyId,
        invocationDepth: runtime.invocationPath.length,
        pendingResumeRoute: runtime.pendingResumeRoute,
      });
      const { output, bypasses, subagencyExit, taskOutcome, pausedAtHumanGate } = await this.executeStepSequence(runtime, subSteps, subCheckpoint.input, {
        finalStepId: subFinalStepId,
        failStepId: subFailStepId,
        initialStepId: subEntryStepId || undefined,
        initialStepIndex: subCheckpoint.stepIndex,
        initialPendingFinalLabel: subCheckpoint.pendingFinalLabel,
        initialPendingTerminalWalkthrough: subCheckpoint.pendingTerminalWalkthrough,
        initialPendingHandoffArtifacts: subCheckpoint.pendingHandoffArtifacts,
        consumedResumeRoute: subCheckpoint.consumedResumeRoute,
      });
      runtime.invocationPath.pop();
      runtime.agencyStack.pop();
      if (pausedAtHumanGate) {
        await this.state.markWrapperWaitingHuman(runtime, step, attempt);
        return { output: '', attempt, stepVisitId: wrapperVisitId, pausedAtHumanGate };
      }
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

  private async prepareStationEvidenceInput(
    runtime: ExecutionRuntime,
    step: ExecutableAgencyStep,
    baseInput: string,
    isDownstream: boolean,
    handoffArtifacts?: readonly string[] | null,
  ): Promise<string> {
    const workspaceRoot = runtime.task.context?.currentPath;
    const [workspaceEvidence, preCheckEvidence] = await Promise.all([
      isDownstream
        ? collectWorkspaceEvidence(workspaceRoot, runtime.abortSignal, {
            handoffArtifacts,
            preExistingDirtySnapshot: runtime.initialWorkspaceBaseline,
          })
        : Promise.resolve(null),
      step.stationConfig?.preCheck
        ? executeStationPreCheck({
            preCheck: step.stationConfig.preCheck,
            workspaceRoot,
            abortSignal: runtime.abortSignal,
            toolRunner: runtime.runPreCheckTool,
          })
        : Promise.resolve(null),
    ]);
    return appendEvidenceBlocks(baseInput, [workspaceEvidence, preCheckEvidence]);
  }

  private resolveStepMaxAttempts(step: ExecutableAgencyStep): number {
    if (isQualityGateStepKind(step.stepKind)) return Math.max(1, (step.maxRetries ?? 0) + 1);
    return this.prep.executionCount(step);
  }

  private async executeAgentStepWithRepeats(
    runtime: ExecutionRuntime,
    input: string,
    step: ExecutableAgencyStep,
    orientation?: StepOrientationMetadata,
  ): Promise<StepRunResult> {
    const visitId = crypto.randomUUID();
    const repeatCount = this.prep.executionCount(step);
    let currentInput = input;
    let lastAttempt = 0;
    let lastAttemptId: string | undefined;
    let sendTasks: SendTaskHandoff[] | undefined;
    let blockedSendTaskReason: string | null | undefined;
    let subagencyExit: { output: string; targetStepId?: string | null } | null = null;

    for (let repeat = 0; repeat < repeatCount; repeat += 1) {
      await this.cancellationHandler.throwIfCancelled(runtime.task.id, runtime.abortSignal);
      const attempt = this.nextAttempt(runtime, step.id);
      const attemptId = crypto.randomUUID();
      lastAttempt = attempt;
      lastAttemptId = attemptId;
      const isDownstream = runtime.completedStepIds.size > 0 && repeat === 0;
      await this.state.markStepRunning(runtime, step, currentInput, attempt, visitId);
      await this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
      let stepInput = currentInput;
      let agentStepStarted = false;
      try {
        if (repeat === 0) {
          stepInput = await this.prepareStationEvidenceInput(runtime, step, currentInput, isDownstream, orientation?.handoffArtifacts);
          if (stepInput !== currentInput) {
            await this.state.updateRunningStepInput(runtime, step, stepInput, attempt);
          }
        }
        if (step.agent?.id) {
          await runtime.onAgentStepStart?.(step, attemptId);
          agentStepStarted = true;
        }
        const result = await this.executeAgentStep(
          runtime.task.id,
          stepInput,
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
          { ...orientation, attempt, maxAttempts: this.resolveStepMaxAttempts(step) },
        );
        if (repeat < repeatCount - 1 || result.subagencyExit || isQualityGateStepKind(step.stepKind)) {
          await this.state.completeStep(runtime, step, stepInput, result.output, attempt, visitId);
        }
        currentInput = result.output;
        sendTasks = result.sendTasks;
        blockedSendTaskReason = result.blockedSendTaskReason;
        subagencyExit = result.subagencyExit ?? null;
        if (subagencyExit) {
          currentInput = subagencyExit.output;
          break;
        }
      } catch (error) {
        if (isTaskCancelledError(error)) throw error;
        await this.state.failStep(runtime, step, stepInput, attempt, error);
        throw error;
      } finally {
        if (agentStepStarted && step.agent?.id) await runtime.onAgentStepEnd?.(step, attemptId);
      }
    }

    return { output: currentInput, attempt: lastAttempt, attemptId: lastAttemptId, stepVisitId: visitId, sendTasks, blockedSendTaskReason, subagencyExit };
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
    orientation?: StepOrientationMetadata & { attempt?: number; maxAttempts?: number },
  ): Promise<{
    output: string;
    sendTasks?: SendTaskHandoff[];
    blockedSendTaskReason?: string | null;
    subagencyExit?: { output: string; targetStepId?: string | null; failed?: boolean } | null;
  }> {
    if (!step.agent?.id) throw new Error(`Station "${step.name}" has no agent configured.`);
    const messageInput: TaskStepMessageInput = {
      taskId,
      collaborationProtocolVersion,
      attemptId,
      stepVisitId,
      projectId,
      stepId: step.id,
      stepKind: step.stepKind ?? 'normal',
      ...this.buildOrientationMessageFields(orientation),
      input,
      originalTaskInput,
      inputSource,
      delegatedAgencyExecution: executingSubagency,
      context,
      attachments,
      abortSignal,
      canExitSubagency: completionMode === 'subagency_terminal',
      terminalStep: completionMode === 'task_terminal',
      continuousLoop: orientation?.continuousLoop,
      completionMode,
      resolveStepExecutions: stepExecutions ? async () => [...stepExecutions] : undefined,
      forceSendTaskHandoff,
    };
    const result = await this.cancellationHandler.promiseWithAbort(this.messageService.generateStepMessage(messageInput), taskId, abortSignal);
    this.cancellationHandler.throwIfCancelled(taskId, abortSignal);
    accumulateStepUsage(result.usage, usage);
    return {
      output: result.output,
      sendTasks: result.sendTasks,
      blockedSendTaskReason: result.blockedSendTaskReason,
      subagencyExit: result.subagencyExit,
    };
  }

  private buildOrientationMessageFields(
    orientation?: StepOrientationMetadata & { attempt?: number; maxAttempts?: number },
  ): Pick<TaskStepMessageInput, 'stepAttempt' | 'stepMaxAttempts' | 'entryStepId' | 'lineTopologySteps' | 'taskTitle'> {
    if (!orientation) return {};
    return {
      stepAttempt: orientation.attempt,
      stepMaxAttempts: orientation.maxAttempts,
      entryStepId: orientation.entryStepId,
      lineTopologySteps: orientation.lineTopologySteps,
      taskTitle: orientation.taskTitle,
    };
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
    options?: {
      finalStepId?: string | null;
      failStepId?: string | null;
      continuousLoop?: boolean;
      initialStepIndex?: number;
      initialStepId?: string;
      initialPendingFinalLabel?: AgencyOutcomeLabel;
      initialPendingTerminalWalkthrough?: string | null;
      initialPendingHandoffArtifacts?: readonly string[] | null;
      consumedResumeRoute?: boolean;
    },
  ): Promise<{
    output: string;
    bypasses: import('../../domain/use-cases/types').QualityGateBypass[];
    routedToChildTasks: boolean;
    subagencyExit?: { output: string; targetStepId?: string | null; failed?: boolean } | null;
    taskOutcome?: { label: AgencyOutcomeLabel; output: string; terminalOutcome?: TaskTerminalOutcome } | null;
    pausedAtHumanGate?: PendingHumanGateState | null;
  }> {
    const finalStepId = options?.finalStepId ?? null;
    const failStepId = options?.failStepId ?? null;
    const continuousLoop = options?.continuousLoop === true;
    const qualityGateBypasses: import('../../domain/use-cases/types').QualityGateBypass[] = [];
    let currentInput = initialInput;
    let stepIndex = options?.initialStepIndex ?? this.resolveInitialStepIndex(steps, options?.initialStepId);
    const entryStepId = options?.initialStepId ?? steps[stepIndex]?.id ?? null;
    const stepDistances = this.computeStepDistances(steps, entryStepId);
    const taskTitle = this.trimNonEmptyString(runtime.task.title);
    const orientation: StepOrientationMetadata = {
      ...(taskTitle ? { taskTitle } : {}),
      entryStepId,
      lineTopologySteps: this.buildLineTopologySummaries(steps, stepDistances, continuousLoop ? null : finalStepId, failStepId),
      continuousLoop,
    };
    let routedToChildTasks = false;
    const pendingRoutes: PendingStepRoute[] = [];
    let pendingFinalLabel: AgencyOutcomeLabel | undefined = options?.initialPendingFinalLabel;
    let pendingTerminalWalkthrough: string | null | undefined = options?.initialPendingTerminalWalkthrough;
    let pendingHandoffArtifacts: readonly string[] | null | undefined = options?.initialPendingHandoffArtifacts;
    let lastIncomingHandoff: Omit<PendingHumanGateHandoff, 'rawInput'> | null =
      options?.consumedResumeRoute && runtime.pendingResumeRoute
        ? {
            fromStepId: runtime.task.stepId ?? null,
            fromStationName: 'Human Reviewer',
            instruction: runtime.pendingResumeRoute.instruction,
            observations: runtime.pendingResumeRoute.observations ?? null,
            artifacts: runtime.pendingResumeRoute.artifacts ?? null,
            verification: runtime.pendingResumeRoute.verification ?? null,
          }
        : null;
    if (options?.consumedResumeRoute && runtime.pendingResumeRoute) {
      runtime.pendingResumeRoute = null;
      await runtime.persist({ pendingResumeRoute: null });
    }
    const visitCounts = new Map<string, number>();
    const consecutiveGateFailures = new Map<string, number>();
    const nudgedAttempts = new Set<string>();
    const maxConfiguredRetries = this.resolveMaxConfiguredRetries(steps);

    while (stepIndex >= 0 && stepIndex < steps.length) {
      const step = steps[stepIndex];
      await this.cancellationHandler.throwIfCancelled(runtime.task.id, runtime.abortSignal);

      // Loop protection: prevent infinite self-routing while honoring configured rework retries
      const maxVisitsPerStep = this.resolveMaxVisitsPerStep(step, maxConfiguredRetries);
      const visits = (visitCounts.get(step.id) ?? 0) + 1;
      visitCounts.set(step.id, visits);
      if (!continuousLoop && visits > maxVisitsPerStep && !isTerminalStepKind(step.stepKind)) {
        this.logger.error(`Step "${step.name}" visited ${visits} times (max ${maxVisitsPerStep}). Routing to fail step.`);
        if (failStepId) {
          const failIndex = steps.findIndex((candidate) => candidate.id === failStepId);
          if (failIndex >= 0) {
            currentInput = `Station "${step.name}" was visited ${visits} times, exceeding the maximum of ${maxVisitsPerStep}. Possible infinite loop detected.`;
            pendingFinalLabel = 'falha';
            stepIndex = failIndex;
            continue;
          }
        }
        throw new Error(`Station "${step.name}" visited ${visits} times. Possible infinite loop.`);
      }

      const isTerminal = isTerminalStepKind(step.stepKind);
      const routeLabel = isTerminal ? pendingFinalLabel : undefined;
      const routeWalkthrough = isTerminal ? pendingTerminalWalkthrough : undefined;
      pendingFinalLabel = undefined;
      pendingTerminalWalkthrough = undefined;
      const stepOrientation = withStepHandoffArtifacts(orientation, pendingHandoffArtifacts);
      pendingHandoffArtifacts = undefined;
      const destinations = continuousLoop && finalStepId ? (step.allowedNextStepIds ?? []).filter((id) => id !== finalStepId) : (step.allowedNextStepIds ?? []);
      const resolvedMode = this.resolveStepCompletionMode(step, runtime, finalStepId, failStepId, continuousLoop);
      step.terminalCapable = resolvedMode.terminalCapable;
      step.completionMode = resolvedMode.completionMode;
      const result = await this.executePlannedStep(runtime, currentInput, step, routeLabel, stepOrientation, routeWalkthrough, {
        steps,
        stepDistances,
        finalStepId,
        failStepId,
        continuousLoop,
        incomingHandoff: lastIncomingHandoff,
      });
      currentInput = result.output;

      if (result.pausedAtHumanGate) {
        return {
          output: '',
          bypasses: qualityGateBypasses,
          routedToChildTasks,
          pausedAtHumanGate: result.pausedAtHumanGate,
        };
      }

      if (result.taskOutcome) {
        if (this.isInsideSubAgency(runtime)) {
          return {
            output: result.output,
            bypasses: qualityGateBypasses,
            routedToChildTasks,
            subagencyExit: { output: result.taskOutcome.output },
          };
        }
        const taskOutcome = this.enrichTaskOutcomeWithBypasses(result.taskOutcome, qualityGateBypasses);
        return { output: result.output, bypasses: qualityGateBypasses, routedToChildTasks, taskOutcome };
      }

      if (result.subagencyExit) {
        return { output: result.subagencyExit.output, bypasses: qualityGateBypasses, routedToChildTasks, subagencyExit: result.subagencyExit };
      }

      if (result.serverContinuation) {
        const targetIndex = steps.findIndex((candidate) => candidate.id === result.serverContinuation?.targetStepId);
        if (targetIndex < 0) throw new Error(`Server continuation target "${result.serverContinuation.targetStepId}" is not executable in this line run.`);
        routedToChildTasks = true;
        currentInput = result.serverContinuation.instruction;
        lastIncomingHandoff = {
          fromStepId: step.id,
          fromStationName: step.name,
          instruction: result.serverContinuation.instruction,
        };
        pendingFinalLabel = result.serverContinuation.label ?? (result.serverContinuation.targetStepId === failStepId ? 'falha' : 'concluído');
        stepIndex = targetIndex;
        continue;
      }

      // Quality gate evaluation logic (rework loop or terminal fail/bypass on retry exhaustion)
      if (!result.sendTasks?.length && isQualityGateStepKind(step.stepKind)) {
        const gateResult = this.qualityGateEvaluator.evaluate(result.output);
        const terminalApproval = gateResult.passed && this.isTerminalQualityGateApproval(runtime, steps, step, finalStepId, failStepId, stepDistances);
        const resolvedWalkthrough = terminalApproval
          ? await this.resolveTerminalQualityGateWalkthrough({
              runtime,
              step,
              result,
              gateResult,
              orientation: stepOrientation,
              nudgedAttempts,
            })
          : gateResult.passed
            ? (this.trimNonEmptyString(gateResult.walkthrough) ?? undefined)
            : undefined;
        await this.state.markQualityGateValidation(runtime, step, result.attempt, gateResult.passed, gateResult.feedback, resolvedWalkthrough);
        await this.progressPublisher.publishQualityGateResult(
          runtime.task.id,
          step,
          resolvedWalkthrough ? { ...gateResult, walkthrough: resolvedWalkthrough } : gateResult,
          result.attempt,
        );

        if (gateResult.passed) {
          consecutiveGateFailures.set(step.id, 0);
          pendingTerminalWalkthrough = resolvedWalkthrough;
          if (terminalApproval && resolvedWalkthrough) {
            currentInput = resolvedWalkthrough;
          }
        } else {
          pendingTerminalWalkthrough = undefined;
          const gateFailureCount = (consecutiveGateFailures.get(step.id) ?? 0) + 1;
          consecutiveGateFailures.set(step.id, gateFailureCount);
          const resolution = await this.resolveFailedQualityGate({
            runtime,
            steps,
            step,
            stepIndex,
            result: continuousLoop ? { ...result, attempt: gateFailureCount } : result,
            gateFeedback: gateResult.feedback,
            failStepId,
            stepDistances,
            qualityGateBypasses,
          });
          currentInput = resolution.nextInput;
          if (resolution.action === 'retry') {
            stepIndex = resolution.nextStepIndex;
            continue;
          }
          if (resolution.action === 'fail_step') {
            pendingFinalLabel = 'falha';
            stepIndex = resolution.nextStepIndex;
            continue;
          }
        }
      }

      if (result.sendTasks && result.sendTasks.length > 0) {
        // Agent explicitly routed via send_task
        const validRoutes = this.collectValidSendTaskRoutes({
          sendTasks: result.sendTasks,
          steps,
          step,
          finalStepId,
          failStepId,
          continuousLoop,
          protocolVersion: runtime.task.collaborationProtocolVersion ?? 1,
          strict: true,
        });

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
                  'Call send_task again now with a valid targetStepId, a required label when routing to a terminal station, and a detailed walkthrough when completing the Line.',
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
                { ...stepOrientation, attempt, maxAttempts: step.maxRetries ?? 1 },
              );
              if (nudgeResult.sendTasks?.length) {
                const nudgeValidRoutes = this.collectValidSendTaskRoutes({
                  sendTasks: nudgeResult.sendTasks,
                  steps,
                  step,
                  finalStepId,
                  failStepId,
                  continuousLoop,
                  protocolVersion: runtime.task.collaborationProtocolVersion ?? 1,
                  strict: false,
                });
                if (nudgeValidRoutes.length > 0) {
                  const nextRoute = nudgeValidRoutes[0];
                  this.attachSendTaskMetadata(runtime, step.id, result.attempt, nextRoute);
                  await this.state.completeStep(
                    runtime,
                    step,
                    this.state.findStepExecution(runtime.stepExecutions, step.id, result.attempt)?.input ?? currentInput,
                    this.resolveCompletedSendTaskOutput(nudgeResult.output, nextRoute),
                    result.attempt,
                  );
                  pendingRoutes.unshift(...nudgeValidRoutes.slice(1));
                  const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
                  if (targetIndex < 0)
                    throw new Error(`Agent routed to station "${nextRoute.targetStepId}", but that station is not executable in this line run.`);
                  routedToChildTasks = true;
                  currentInput = nextRoute.input;
                  lastIncomingHandoff = {
                    fromStepId: step.id,
                    fromStationName: step.name,
                    instruction: nextRoute.instruction ?? nextRoute.input,
                    observations: nextRoute.observations ?? null,
                    artifacts: nextRoute.artifacts ?? null,
                    verification: nextRoute.verification ?? null,
                  };
                  pendingFinalLabel = nextRoute.label;
                  pendingTerminalWalkthrough = this.resolveNextTerminalWalkthrough(steps[targetIndex], nextRoute);
                  pendingHandoffArtifacts = nextRoute.artifacts;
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

        const nextRoute = validRoutes[0];
        this.attachSendTaskMetadata(runtime, step.id, result.attempt, nextRoute);
        await this.state.completeStep(
          runtime,
          step,
          this.state.findStepExecution(runtime.stepExecutions, step.id, result.attempt)?.input ?? currentInput,
          this.resolveCompletedSendTaskOutput(result.output, nextRoute),
          result.attempt,
        );
        pendingRoutes.unshift(...validRoutes.slice(1));
        const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
        if (targetIndex < 0) {
          throw new Error(`Agent routed to station "${nextRoute.targetStepId}", but that station is not executable in this line run.`);
        }
        routedToChildTasks = true;
        currentInput = nextRoute.input;
        lastIncomingHandoff = {
          fromStepId: step.id,
          fromStationName: step.name,
          instruction: nextRoute.instruction ?? nextRoute.input,
          observations: nextRoute.observations ?? null,
          artifacts: nextRoute.artifacts ?? null,
          verification: nextRoute.verification ?? null,
        };
        pendingFinalLabel = nextRoute.label;
        pendingTerminalWalkthrough = this.resolveNextTerminalWalkthrough(steps[targetIndex], nextRoute);
        pendingHandoffArtifacts = nextRoute.artifacts;
        stepIndex = targetIndex;
        continue;
      }

      // Legacy parentId parallel containers are server-owned aggregation nodes,
      // not model actors. Their child outputs advance deterministically and
      // must never be subjected to the agent handoff protocol.
      // NO send_task was returned by the agent — nudge with explicit tool-calling reminders,
      // then deterministically auto-forward when a unique non-fail destination exists.
      if (!isTerminalStepKind(step.stepKind) && !isQualityGateStepKind(step.stepKind)) {
        const nudgeKey = result.attemptId ?? `${result.stepVisitId ?? step.id}:${result.attempt}`;
        const originalWorkOutput = currentInput;
        const attempt = runtime.attemptsByStep.get(step.id) ?? 1;
        const completionMode = step.completionMode ?? 'handoff';
        const destinationIds = step.allowedNextStepIds?.length
          ? step.allowedNextStepIds
          : completionMode === 'task_terminal' && finalStepId && !continuousLoop
            ? [finalStepId]
            : [];
        const destinationLabels = destinationIds
          .map((id) => steps.find((candidate) => candidate.id === id))
          .filter((candidate): candidate is ExecutableAgencyStep => Boolean(candidate))
          .filter((candidate) => !(continuousLoop && (candidate.id === finalStepId || isFinalStepKind(candidate.stepKind))))
          .map((candidate) => ({ id: candidate.id, name: candidate.name }));

        let routedViaNudge = false;
        let effectiveWorkOutput = originalWorkOutput;
        let hookBlockedReason: string | undefined =
          trimOptionalText(result.blockedSendTaskReason) ?? (isHookBlockedMessage(originalWorkOutput) ? originalWorkOutput.trim() : undefined);
        let lastNudgeError: string | undefined;
        let hookBlockRecoveryAttempted = false;

        const applyRecoveredSendTasks = async (
          recoveredSendTasks: SendTaskHandoff[] | undefined,
          recoveredOutput: string,
          fallbackInput: string,
        ): Promise<boolean> => {
          if (!recoveredSendTasks?.length) return false;
          const validRoutes = this.collectValidSendTaskRoutes({
            sendTasks: recoveredSendTasks,
            steps,
            step,
            finalStepId,
            failStepId,
            continuousLoop,
            protocolVersion: runtime.task.collaborationProtocolVersion ?? 1,
            strict: false,
          });
          if (validRoutes.length === 0) return false;
          pendingRoutes.unshift(...validRoutes.slice(1));
          const nextRoute = validRoutes[0];
          const targetIndex = steps.findIndex((candidate) => candidate.id === nextRoute.targetStepId);
          if (targetIndex < 0) return false;
          this.attachSendTaskMetadata(runtime, step.id, attempt, nextRoute);
          await this.state.completeStep(
            runtime,
            step,
            this.state.findStepExecution(runtime.stepExecutions, step.id, attempt)?.input ?? fallbackInput,
            this.resolveCompletedSendTaskOutput(recoveredOutput, nextRoute),
            attempt,
          );
          routedToChildTasks = true;
          currentInput = nextRoute.input;
          lastIncomingHandoff = {
            fromStepId: step.id,
            fromStationName: step.name,
            instruction: nextRoute.instruction ?? nextRoute.input,
            observations: nextRoute.observations ?? null,
            artifacts: nextRoute.artifacts ?? null,
            verification: nextRoute.verification ?? null,
          };
          pendingFinalLabel = nextRoute.label;
          pendingTerminalWalkthrough = this.resolveNextTerminalWalkthrough(steps[targetIndex], nextRoute);
          pendingHandoffArtifacts = nextRoute.artifacts;
          stepIndex = targetIndex;
          hookBlockedReason = undefined;
          routedViaNudge = true;
          return true;
        };

        const runFullToolHookBlockRecovery = async (reason: string): Promise<boolean> => {
          hookBlockRecoveryAttempted = true;
          this.logger.warn(
            `Step "${step.name}" had send_task blocked by a lifecycle hook (${reason.slice(0, 200)}). Running full-tool recovery turn with all station tools enabled.`,
          );
          try {
            const hookRecoveryResult = await this.executeAgentStep(
              runtime.task.id,
              [
                `Your previous send_task call was blocked by a station lifecycle hook:\n${reason}`,
                'All station tools (including execute_tools and native workspace/task tools) are now enabled for this recovery turn.',
                'First fulfill any unmet requirement from the hook message using native tool calls (without duplicating actions that already succeeded), then call send_task to complete this station.',
              ].join('\n\n'),
              step,
              runtime.usage,
              runtime.abortSignal,
              'previous-step-output',
              runtime.task.context ?? undefined,
              runtime.task.attachments ?? undefined,
              runtime.agencyStack.length > 1,
              runtime.stepExecutions,
              runtime.task.input ?? undefined,
              false,
              false,
              runtime.task.projectId,
              result.attemptId,
              result.stepVisitId,
              completionMode,
              runtime.task.collaborationProtocolVersion ?? 1,
              { ...stepOrientation, attempt, maxAttempts: step.maxRetries ?? 1 },
            );
            if (hookRecoveryResult.output?.trim()) {
              effectiveWorkOutput = hookRecoveryResult.output;
              currentInput = hookRecoveryResult.output;
            }
            if (await applyRecoveredSendTasks(hookRecoveryResult.sendTasks, hookRecoveryResult.output, effectiveWorkOutput)) {
              return true;
            }
            hookBlockedReason = trimOptionalText(hookRecoveryResult.blockedSendTaskReason) ?? reason;
          } catch (hookRecoveryError) {
            if (isTaskCancelledError(hookRecoveryError)) throw hookRecoveryError;
            this.logger.warn(
              `Hook-block full-tool recovery failed for step "${step.name}": ${hookRecoveryError instanceof Error ? hookRecoveryError.message : String(hookRecoveryError)}`,
            );
          }
          return false;
        };

        if (!nudgedAttempts.has(nudgeKey)) {
          nudgedAttempts.add(nudgeKey);

          // If the model emitted raw unexecuted tool markup (e.g. malformed/spaced <tool_call>, <execute_tools>,
          // DeepSeek DSML, or hallucinated <function_results>), grant one full-tool recovery turn BEFORE
          // restricting tools to send_task only, so it can finish its actual station work.
          if (containsRawToolMarkup(effectiveWorkOutput)) {
            this.logger.warn(`Step "${step.name}" ended with raw unexecuted tool markup. Running full-tool continuation recovery before send_task nudge.`);
            try {
              const recoveryResult = await this.executeAgentStep(
                runtime.task.id,
                [
                  'Your previous response ended with raw XML/markup or simulated tool text instead of a native tool call; only that trailing markup was NOT executed (any earlier tool calls that already returned results DID execute).',
                  'Do not duplicate actions that already succeeded. Execute only any remaining required native tool call(s) for this station (all station tools are available) and finish by calling send_task.',
                  '',
                  `Trailing unexecuted excerpt:\n${effectiveWorkOutput.slice(-1500)}`,
                ].join('\n'),
                step,
                runtime.usage,
                runtime.abortSignal,
                'previous-step-output',
                runtime.task.context ?? undefined,
                runtime.task.attachments ?? undefined,
                runtime.agencyStack.length > 1,
                runtime.stepExecutions,
                runtime.task.input ?? undefined,
                false,
                false,
                runtime.task.projectId,
                result.attemptId,
                result.stepVisitId,
                completionMode,
                runtime.task.collaborationProtocolVersion ?? 1,
                { ...stepOrientation, attempt, maxAttempts: step.maxRetries ?? 1 },
              );
              if (recoveryResult.output?.trim()) {
                effectiveWorkOutput = recoveryResult.output;
                currentInput = recoveryResult.output;
              }
              if (!(await applyRecoveredSendTasks(recoveryResult.sendTasks, recoveryResult.output, effectiveWorkOutput))) {
                const blockedFromRecovery =
                  trimOptionalText(recoveryResult.blockedSendTaskReason) ??
                  (isHookBlockedMessage(recoveryResult.output) ? recoveryResult.output.trim() : undefined);
                if (blockedFromRecovery) hookBlockedReason = blockedFromRecovery;
              }
            } catch (recoveryError) {
              if (isTaskCancelledError(recoveryError)) throw recoveryError;
              this.logger.warn(
                `Tool-continuation recovery failed for step "${step.name}": ${recoveryError instanceof Error ? recoveryError.message : String(recoveryError)}`,
              );
            }
          }

          if (routedViaNudge) {
            continue;
          }

          if (hookBlockedReason && !hookBlockRecoveryAttempted) {
            await runFullToolHookBlockRecovery(hookBlockedReason);
            if (routedViaNudge) {
              continue;
            }
          }

          const maxProtocolNudges = 2;
          for (let reminderAttempt = 1; !hookBlockedReason && reminderAttempt <= maxProtocolNudges; reminderAttempt += 1) {
            this.logger.warn(
              `Step "${step.name}" completed without calling send_task. Sending protocol nudge ${reminderAttempt}/${maxProtocolNudges} in the current attempt.`,
            );
            try {
              const nudgeResult = await this.executeAgentStep(
                runtime.task.id,
                buildProtocolNudgeUserMessage({
                  completionMode,
                  workOutput: effectiveWorkOutput,
                  allowedDestinations: destinationIds,
                  destinationLabels,
                  reminderAttempt,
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
                { ...stepOrientation, attempt, maxAttempts: step.maxRetries ?? 1 },
              );
              lastNudgeError = undefined;
              if (await applyRecoveredSendTasks(nudgeResult.sendTasks, nudgeResult.output, originalWorkOutput)) {
                break;
              }
              const blockedFromNudge =
                trimOptionalText(nudgeResult.blockedSendTaskReason) ?? (isHookBlockedMessage(nudgeResult.output) ? nudgeResult.output.trim() : undefined);
              if (blockedFromNudge) {
                hookBlockedReason = blockedFromNudge;
                if (!hookBlockRecoveryAttempted) {
                  await runFullToolHookBlockRecovery(blockedFromNudge);
                }
                break;
              }
              currentInput = nudgeResult.output || originalWorkOutput;
            } catch (nudgeError) {
              if (isTaskCancelledError(nudgeError)) throw nudgeError;
              const errorText = nudgeError instanceof Error ? nudgeError.message : String(nudgeError);
              lastNudgeError = errorText;
              this.logger.error(`Nudge retry ${reminderAttempt} failed for step "${step.name}": ${errorText}`);
              if (isHookBlockedMessage(errorText)) {
                hookBlockedReason = errorText;
                if (!hookBlockRecoveryAttempted) {
                  await runFullToolHookBlockRecovery(errorText);
                }
                break;
              }
            }
          }
          if (routedViaNudge) {
            continue;
          }
        }

        // Deterministic fallback: when there is exactly one unambiguous non-fail next station
        // and the agent produced a real response (without a blocked lifecycle hook, failed nudge,
        // or raw unexecuted tool markup), forward its last response with an explicit warning.
        const fallbackCandidates = destinationLabels.filter(
          (dest) => dest.id !== failStepId && dest.id !== step.id && !isFailStepKind(steps.find((s) => s.id === dest.id)?.stepKind),
        );
        const fallbackOutput = effectiveWorkOutput.trim() || originalWorkOutput.trim() || currentInput.trim();
        const hasUnresolvedRawToolMarkup = containsRawToolMarkup(effectiveWorkOutput);
        if (
          !hookBlockedReason &&
          !lastNudgeError &&
          !hasUnresolvedRawToolMarkup &&
          fallbackCandidates.length === 1 &&
          !isHumanGateStepKind(step.stepKind) &&
          fallbackOutput.length > 0
        ) {
          const targetId = fallbackCandidates[0].id;
          const targetIndex = steps.findIndex((candidate) => candidate.id === targetId);
          if (targetIndex >= 0) {
            const targetStep = steps[targetIndex];
            const isTargetFinal = targetStep.id === finalStepId || isFinalStepKind(targetStep.stepKind);
            const fallbackInstruction = `[Aviso de fallback automático: a estação "${step.name}" finalizou sem acionar send_task; encaminhando automaticamente a última resposta para "${targetStep.name}".]\n\n${fallbackOutput}`;
            const fallbackObservation = `Station "${step.name}" finished without calling send_task after explicit reminders; auto-forwarded to sole allowed next station "${targetStep.name}".`;
            this.logger.warn(fallbackObservation);
            const syntheticRoute = {
              targetStepId: targetStep.id,
              input: fallbackInstruction,
              instruction: fallbackInstruction,
              observations: fallbackObservation,
              ...(isTargetFinal ? { label: 'concluído' as AgencyOutcomeLabel, walkthrough: fallbackOutput } : {}),
            };
            this.attachSendTaskMetadata(runtime, step.id, attempt, syntheticRoute);
            await this.state.completeStep(
              runtime,
              step,
              this.state.findStepExecution(runtime.stepExecutions, step.id, attempt)?.input ?? fallbackOutput,
              fallbackOutput,
              attempt,
            );
            routedToChildTasks = true;
            currentInput = syntheticRoute.input;
            lastIncomingHandoff = {
              fromStepId: step.id,
              fromStationName: step.name,
              instruction: syntheticRoute.instruction,
              observations: syntheticRoute.observations,
              artifacts: null,
              verification: null,
            };
            pendingFinalLabel = syntheticRoute.label;
            pendingTerminalWalkthrough = this.resolveNextTerminalWalkthrough(targetStep, syntheticRoute);
            pendingHandoffArtifacts = undefined;
            stepIndex = targetIndex;
            continue;
          }
        }

        // Final failure: route to fail step
        const failureReason = hookBlockedReason
          ? `Step "${step.name}" could not complete send_task because a lifecycle hook blocked it: ${hookBlockedReason}`
          : lastNudgeError
            ? `Step "${step.name}" failed protocol handoff nudge: ${lastNudgeError}`
            : hasUnresolvedRawToolMarkup
              ? `Step "${step.name}" ended with raw unexecuted tool markup and did not emit send_task.`
              : `Step "${step.name}" did not emit the required terminal protocol tool after an explicit nudge.`;
        await this.state.failStep(runtime, step, currentInput, runtime.attemptsByStep.get(step.id) ?? 1, new Error(failureReason));
        this.logger.warn(`${failureReason} Routing to "${AGENCY_FAIL_STEP_NAME}".`);
        if (failStepId) {
          const failIndex = steps.findIndex((candidate) => candidate.id === failStepId);
          if (failIndex >= 0) {
            currentInput = hookBlockedReason
              ? `Agent in station "${step.name}" was blocked from calling send_task by a lifecycle hook: ${hookBlockedReason}`
              : lastNudgeError
                ? `Agent in station "${step.name}" could not complete send_task because protocol nudge failed: ${lastNudgeError}`
                : `Agent in station "${step.name}" did not use send_task to indicate the next station after being explicitly reminded. The task is being routed to failure. Last output: ${currentInput}`;
            pendingFinalLabel = 'falha';
            stepIndex = failIndex;
            continue;
          }
        }
        throw new Error(failureReason);
      }

      // Automated gates follow the declared graph, independent of storage order.
      if (isQualityGateStepKind(step.stepKind)) {
        const nextStepId = this.resolveQualityGateForwardStepId(steps, step, continuousLoop ? null : finalStepId, failStepId, stepDistances);
        const nextIndex = steps.findIndex((candidate) => candidate.id === nextStepId);
        if (nextIndex < 0) throw new Error(`Quality gate "${step.name}" targets a station outside this line.`);
        lastIncomingHandoff = {
          fromStepId: step.id,
          fromStationName: step.name,
          instruction: currentInput,
        };
        if (nextStepId === finalStepId) pendingFinalLabel = 'concluído';
        if (nextStepId === failStepId) pendingFinalLabel = 'falha';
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
        pendingTerminalWalkthrough = this.resolveNextTerminalWalkthrough(steps[targetIndex], nextRoute);
        pendingHandoffArtifacts = nextRoute.artifacts;
        stepIndex = targetIndex;
        continue;
      }

      // Should not reach here — break out of loop
      break;
    }

    return { output: currentInput, bypasses: qualityGateBypasses, routedToChildTasks };
  }

  private resolveMaxConfiguredRetries(steps: ExecutableAgencyStep[]): number {
    let maxRetries = 0;
    for (const candidate of steps) {
      if (typeof candidate.maxRetries === 'number' && candidate.maxRetries > maxRetries) {
        maxRetries = candidate.maxRetries;
      }
    }
    return maxRetries;
  }

  private resolveMaxVisitsPerStep(step: ExecutableAgencyStep, maxConfiguredRetries: number): number {
    const effectiveRetries = Math.max(step.maxRetries ?? 0, maxConfiguredRetries);
    return Math.max(12, effectiveRetries + 4);
  }

  private async recordQualityGateBypass(runtime: ExecutionRuntime, bypass: QualityGateBypass): Promise<void> {
    const currentContext = (runtime.task.context ?? {}) as Record<string, unknown>;
    const existing = Array.isArray(currentContext.qualityGateBypasses) ? (currentContext.qualityGateBypasses as QualityGateBypass[]) : [];
    const nextContext = { ...currentContext, qualityGateBypasses: [...existing, bypass] };
    runtime.task.context = nextContext as typeof runtime.task.context;
    await runtime.persist({ context: nextContext } as never);
  }

  private mapOutcomeLabelToStatus(label: AgencyOutcomeLabel): 'completed' | 'failed' | 'cancelled' {
    if (label === 'falha') return 'failed';
    if (label === 'cancelado') return 'cancelled';
    return 'completed';
  }

  private enrichTaskOutcomeWithBypasses(
    taskOutcome: NonNullable<StepRunResult['taskOutcome']>,
    bypasses: QualityGateBypass[],
  ): NonNullable<StepRunResult['taskOutcome']> {
    if (bypasses.length === 0) return taskOutcome;
    const summary = bypasses.map((bypass) => `${bypass.stepName} (${bypass.attempt}/${bypass.maxRetries}): ${bypass.feedback}`).join('; ');
    const base: TaskTerminalOutcome = {
      status: this.mapOutcomeLabelToStatus(taskOutcome.label),
      summary: taskOutcome.output,
      failureCode: 'QUALITY_GATE_BYPASSED',
      failureMessage: summary,
      reason: `Quality gate bypassed: ${summary}`,
    };
    return {
      ...taskOutcome,
      terminalOutcome: { ...base, ...taskOutcome.terminalOutcome, validation: 'quality_gate_bypassed' },
    };
  }

  private resolveInitialStepIndex(steps: ExecutableAgencyStep[], initialStepId?: string): number {
    if (!initialStepId) throw new Error('Line graph has no explicit entryStationId.');
    const index = steps.findIndex((step) => step.id === initialStepId);
    if (index < 0) throw new Error(`Line entry station ${initialStepId} is not available for execution.`);
    return index;
  }

  private async executeTerminalStep(
    runtime: ExecutionRuntime,
    input: string,
    step: ExecutableAgencyStep,
    label: AgencyOutcomeLabel,
    walkthrough?: string | null,
  ): Promise<StepRunResult> {
    const attempt = this.nextAttempt(runtime, step.id);
    await this.state.markStepRunning(runtime, step, input, attempt);
    await this.progressPublisher.publishStepStart(runtime.task.id, step, attempt);
    const output = `[${label}] ${input}`;
    await this.state.completeStep(runtime, step, input, output, attempt);
    if (this.isInsideSubAgency(runtime)) {
      return { output, attempt, subagencyExit: { output: input, failed: isFailStepKind(step.stepKind) || label === 'falha' } };
    }
    const cleanWalkthrough = this.trimNonEmptyString(walkthrough);
    return {
      output,
      attempt,
      taskOutcome: cleanWalkthrough
        ? {
            label,
            output: input,
            terminalOutcome: {
              status: this.mapOutcomeLabelToStatus(label),
              summary: cleanWalkthrough,
              walkthrough: cleanWalkthrough,
            },
          }
        : { label, output: input },
    };
  }

  private isInsideSubAgency(runtime: ExecutionRuntime): boolean {
    return runtime.agencyStack.length > 1;
  }

  private summarizeTopologyStep(step: ExecutableAgencyStep, parentId: string | null): LineTopologyStepSummary {
    return {
      id: step.id,
      name: step.name,
      description: step.description ?? null,
      stepKind: step.stepKind ?? 'normal',
      parentId,
      returnStepId: step.returnStepId ?? null,
      allowedNextStepIds: step.allowedNextStepIds ?? [],
      agentName: step.agent?.name ?? null,
      subAgencyName: step.subAgency?.name ?? null,
    };
  }

  private isStandaloneQualityGate(step: ExecutableAgencyStep, parentId: string | null): boolean {
    return !parentId && isQualityGateStepKind(step.stepKind) && !step.parallelChildren?.length && !step.subAgency?.id;
  }

  private buildLineTopologySummaries(
    steps: ExecutableAgencyStep[],
    stepDistances: Map<string, number>,
    finalStepId: string | null,
    failStepId: string | null,
  ): LineTopologyStepSummary[] {
    const summaries = new Map<string, LineTopologyStepSummary>();
    const visit = (step: ExecutableAgencyStep, parentId: string | null) => {
      if (summaries.has(step.id)) return;
      const summary = this.summarizeTopologyStep(step, parentId);
      summaries.set(step.id, summary);
      if (this.isStandaloneQualityGate(step, parentId)) {
        summary.qualityGate = this.summarizeQualityGate(steps, step, stepDistances, finalStepId, failStepId);
      }
      for (const child of step.parallelChildren ?? []) {
        if (this.prep.isExecutableStep(child)) visit(child, step.id);
      }
    };
    for (const step of steps) visit(step, step.parentId ?? null);
    return [...summaries.values()];
  }

  private summarizeQualityGate(
    steps: ExecutableAgencyStep[],
    step: ExecutableAgencyStep,
    stepDistances: Map<string, number>,
    finalStepId: string | null,
    failStepId: string | null,
  ): LineTopologyStepSummary['qualityGate'] {
    // Use the same decisions as execution, including legacy graphs without returnStepId.
    let approvedStepId: string;
    try {
      approvedStepId = this.resolveQualityGateForwardStepId(steps, step, finalStepId, failStepId, stepDistances);
    } catch {
      // Orientation must not fail a run because of a gate it may never visit.
      return undefined;
    }
    const maxRetries = step.maxRetries ?? 0;
    const retryIndex = maxRetries > 0 ? this.resolveQualityGateRetryIndex(steps, steps.indexOf(step), step, stepDistances) : -1;
    return {
      approvedStepId,
      retryStepId: steps[retryIndex]?.id ?? null,
      maxRetries,
      onMaxRetriesExceeded: step.stationConfig?.onMaxRetriesExceeded ?? 'fail',
    };
  }

  private attachSendTaskMetadata(runtime: ExecutionRuntime, stepId: string, attempt: number, route: PendingStepRoute): void {
    const existing = this.state.findStepExecution(runtime.stepExecutions, stepId, attempt);
    if (!existing) return;
    if (route.observations) existing.observations = route.observations;
    if (route.artifacts?.length) existing.artifacts = [...route.artifacts];
    if (route.verification) existing.verification = route.verification;
    if (route.walkthrough) existing.walkthrough = route.walkthrough;
  }

  private resolveCompletedSendTaskOutput(rawOutput: string, route: PendingStepRoute): string {
    if (rawOutput.trim()) return rawOutput;
    return route.walkthrough ?? route.observations ?? route.instruction ?? route.input;
  }

  private resolveNextTerminalWalkthrough(targetStep: ExecutableAgencyStep | undefined, route: PendingStepRoute): string | undefined {
    return isTerminalStepKind(targetStep?.stepKind) ? (route.walkthrough ?? undefined) : undefined;
  }

  private isTerminalQualityGateApproval(
    runtime: ExecutionRuntime,
    steps: ExecutableAgencyStep[],
    step: ExecutableAgencyStep,
    finalStepId: string | null,
    failStepId: string | null,
    stepDistances: Map<string, number>,
  ): boolean {
    if (!finalStepId || this.isInsideSubAgency(runtime)) return false;
    try {
      return this.resolveQualityGateForwardStepId(steps, step, finalStepId, failStepId, stepDistances) === finalStepId;
    } catch {
      return false;
    }
  }

  private async resolveTerminalQualityGateWalkthrough(input: {
    runtime: ExecutionRuntime;
    step: ExecutableAgencyStep;
    result: StepRunResult;
    gateResult: import('../../domain/use-cases/types').QualityGateResult;
    orientation: StepOrientationMetadata;
    nudgedAttempts: Set<string>;
  }): Promise<string> {
    const existing = this.trimNonEmptyString(input.gateResult.walkthrough);
    if (existing && existing.length >= MIN_TERMINAL_WALKTHROUGH_CHARS) return existing;

    const nudgeKey = `${input.result.attemptId ?? `${input.result.stepVisitId ?? input.step.id}:${input.result.attempt}`}:quality-gate-walkthrough`;
    const protocolVersion = input.runtime.task.collaborationProtocolVersion ?? 1;
    if (protocolVersion >= 3 && !input.nudgedAttempts.has(nudgeKey)) {
      input.nudgedAttempts.add(nudgeKey);
      const nudged = await this.nudgeTerminalQualityGateWalkthrough(input.runtime, input.step, input.result, input.gateResult.feedback, input.orientation);
      if (nudged) return nudged;
    }

    return this.synthesizeTerminalWalkthrough(input.runtime.stepExecutions, input.step.id, input.gateResult.feedback);
  }

  private async nudgeTerminalQualityGateWalkthrough(
    runtime: ExecutionRuntime,
    step: ExecutableAgencyStep,
    result: StepRunResult,
    feedback: string,
    orientation: StepOrientationMetadata,
  ): Promise<string | undefined> {
    try {
      const nudgeResult = await this.executeAgentStep(
        runtime.task.id,
        buildTerminalQualityGateWalkthroughNudge(feedback),
        step,
        runtime.usage,
        runtime.abortSignal,
        'previous-step-output',
        runtime.task.context ?? undefined,
        runtime.task.attachments ?? undefined,
        runtime.agencyStack.length > 1,
        runtime.stepExecutions,
        runtime.task.input ?? undefined,
        false,
        false,
        runtime.task.projectId,
        result.attemptId,
        result.stepVisitId,
        'quality_gate',
        runtime.task.collaborationProtocolVersion ?? 3,
        { ...orientation, attempt: result.attempt, maxAttempts: this.resolveStepMaxAttempts(step) },
      );
      const extracted = this.trimNonEmptyString(this.qualityGateEvaluator.extractWalkthrough(nudgeResult.output));
      if (extracted && extracted.length >= MIN_TERMINAL_WALKTHROUGH_CHARS) return extracted;
    } catch (nudgeError) {
      if (isTaskCancelledError(nudgeError)) throw nudgeError;
      this.logger.warn(`Terminal quality gate walkthrough nudge failed for step "${step.name}": ${nudgeError}`);
    }
    return undefined;
  }

  private synthesizeTerminalWalkthrough(stepExecutions: readonly StepExecutionRecord[], currentStepId: string, feedback: string): string {
    const completed = selectCompletedUpstreamExecutions(stepExecutions, currentStepId);
    return buildSynthesizedWalkthroughText(completed, feedback);
  }

  private buildReworkContinuationInput(runtime: ExecutionRuntime, returnStep: ExecutableAgencyStep | undefined, feedback: string): string {
    const previousRecord = returnStep ? this.findLastCompletedStepExecution(runtime.stepExecutions, returnStep.id) : undefined;
    const previousObservations = previousRecord?.observations?.trim() || previousRecord?.output?.trim() || null;
    return this.qualityGateEvaluator.buildContinuationInput({
      previousObservations,
      previousArtifacts: previousRecord?.artifacts ?? null,
      actionItems: feedback,
    });
  }

  private findLastCompletedStepExecution(records: readonly import('../types/task.types').StepExecutionRecord[], stepId: string) {
    for (let index = records.length - 1; index >= 0; index -= 1) {
      const record = records[index];
      if (record.stepId === stepId && record.status === 'completed') return record;
    }
    return undefined;
  }

  private async resolveFailedQualityGate(input: {
    runtime: ExecutionRuntime;
    steps: ExecutableAgencyStep[];
    step: ExecutableAgencyStep;
    stepIndex: number;
    result: StepRunResult;
    gateFeedback: string;
    failStepId: string | null;
    stepDistances: Map<string, number>;
    qualityGateBypasses: QualityGateBypass[];
  }): Promise<QualityGateFailureResolution> {
    const maxAttempts = Math.max(1, (input.step.maxRetries ?? 0) + 1);
    if (input.result.attempt < maxAttempts) {
      const nextStepIndex = this.resolveQualityGateRetryIndex(input.steps, input.stepIndex, input.step, input.stepDistances);
      const nextInput = this.buildReworkContinuationInput(input.runtime, input.steps[nextStepIndex], input.gateFeedback);
      return { action: 'retry', nextStepIndex, nextInput };
    }

    if (input.step.stationConfig?.onMaxRetriesExceeded === 'bypass') {
      const bypass: QualityGateBypass = {
        stepName: input.step.name,
        attempt: input.result.attempt,
        maxRetries: maxAttempts,
        feedback: input.gateFeedback,
      };
      input.qualityGateBypasses.push(bypass);
      await this.recordQualityGateBypass(input.runtime, bypass);
      return {
        action: 'bypass',
        nextInput: this.qualityGateEvaluator.buildBypassInput(input.gateFeedback, input.result.output, input.step.name, input.result.attempt, maxAttempts),
      };
    }

    const failureMessage = this.qualityGateEvaluator.buildMaxRetriesFailureOutput(input.step.name, input.result.attempt, maxAttempts, input.gateFeedback);
    if (input.failStepId) {
      const failIndex = input.steps.findIndex((candidate) => candidate.id === input.failStepId);
      if (failIndex >= 0) return { action: 'fail_step', nextStepIndex: failIndex, nextInput: failureMessage };
    }
    throw new Error(failureMessage);
  }

  private resolveSendTaskTargetStepId(steps: ExecutableAgencyStep[], targetStepId?: string | null, allowedIds?: readonly string[]): string | null {
    const catalog = steps.map((step) => ({ id: step.id, name: step.name }));
    return resolveNamedSendTaskTargetStepId(catalog, targetStepId, allowedIds);
  }

  private isAllDestinationsTerminal(step: ExecutableAgencyStep, finalStepId: string | null, failStepId: string | null): boolean {
    if (isTerminalStepKind(step.stepKind)) return false;
    const destinations = step.allowedNextStepIds ?? [];
    return destinations.length === 0 || destinations.every((id) => id === finalStepId || id === failStepId);
  }

  private resolveStepCompletionMode(
    step: ExecutableAgencyStep,
    runtime: ExecutionRuntime,
    finalStepId: string | null,
    failStepId: string | null,
    continuousLoop = false,
  ): { terminalCapable: boolean; completionMode: import('../types/task.types').AgencyCompletionMode } {
    if (step.completionMode === 'parallel_branch') {
      return { terminalCapable: false, completionMode: 'parallel_branch' };
    }
    if (isQualityGateStepKind(step.stepKind) && !step.parallelChildren?.length) {
      return { terminalCapable: false, completionMode: 'quality_gate' };
    }
    if (continuousLoop) {
      return { terminalCapable: false, completionMode: 'handoff' };
    }
    const terminalCapable = this.isAllDestinationsTerminal(step, finalStepId, failStepId);
    const terminalMode = runtime.agencyStack.length > 1 ? 'subagency_terminal' : 'task_terminal';
    return { terminalCapable, completionMode: terminalCapable ? terminalMode : 'handoff' };
  }

  private collectValidSendTaskRoutes(input: {
    sendTasks: Array<SendTaskHandoff | { instruction: string; targetStepId?: string | null; label?: AgencyOutcomeLabel | string | null }>;
    steps: ExecutableAgencyStep[];
    step: ExecutableAgencyStep;
    finalStepId: string | null;
    failStepId: string | null;
    continuousLoop?: boolean;
    protocolVersion: number;
    strict: boolean;
  }): PendingStepRoute[] {
    const validRoutes: PendingStepRoute[] = [];
    for (const sendTask of input.sendTasks) {
      const route = this.resolveOneSendTaskRoute(sendTask, input);
      if (route) validRoutes.push(route);
    }
    return validRoutes;
  }

  private trimNonEmptyString(value: string | null | undefined): string | undefined {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return trimmed || undefined;
  }

  private normalizeArtifactEntries(entries: string[] | null | undefined): string[] | undefined {
    if (!Array.isArray(entries)) return undefined;
    const normalized = [...new Set(entries.map((item) => this.trimNonEmptyString(item)).filter((item): item is string => Boolean(item)))];
    return normalized.length > 0 ? normalized : undefined;
  }

  private extractHandoffFields(sendTask: {
    observations?: string | null;
    artifacts?: string[] | null;
    verification?: string | null;
    walkthrough?: string | null;
  }): Pick<PendingStepRoute, 'observations' | 'artifacts' | 'verification' | 'walkthrough'> {
    const fields: Pick<PendingStepRoute, 'observations' | 'artifacts' | 'verification' | 'walkthrough'> = {};
    const observations = this.trimNonEmptyString(sendTask.observations);
    const artifacts = this.normalizeArtifactEntries(sendTask.artifacts);
    const verification = this.trimNonEmptyString(sendTask.verification);
    const walkthrough = this.trimNonEmptyString(sendTask.walkthrough);
    if (observations) fields.observations = observations;
    if (artifacts) fields.artifacts = artifacts;
    if (verification) fields.verification = verification;
    if (walkthrough) fields.walkthrough = walkthrough;
    return fields;
  }

  private resolveStandardSendTaskRoute(
    sendTask: { instruction: string; observations?: string | null; artifacts?: string[] | null; verification?: string | null; walkthrough?: string | null },
    targetStepId: string,
    context: { step: ExecutableAgencyStep; strict: boolean },
  ): PendingStepRoute | null {
    const allowed = context.step.allowedNextStepIds?.length > 0 ? context.step.allowedNextStepIds.includes(targetStepId) : true;
    if (allowed) {
      const handoff = this.extractHandoffFields(sendTask);
      return {
        targetStepId,
        instruction: sendTask.instruction,
        input: formatPreviousStationHandoff({
          fromStationName: context.step.name || context.step.id,
          instruction: sendTask.instruction,
          ...handoff,
        }),
        ...handoff,
      };
    }
    if (context.strict) this.logger.warn(`Agent tried to route to unauthorized step ${targetStepId}. Route blocked.`);
    return null;
  }

  private resolveOneSendTaskRoute(
    sendTask: {
      instruction: string;
      targetStepId?: string | null;
      label?: AgencyOutcomeLabel | string | null;
      observations?: string | null;
      artifacts?: string[] | null;
      verification?: string | null;
      walkthrough?: string | null;
    },
    context: {
      steps: ExecutableAgencyStep[];
      step: ExecutableAgencyStep;
      finalStepId: string | null;
      failStepId: string | null;
      continuousLoop?: boolean;
      protocolVersion: number;
      strict: boolean;
    },
  ): PendingStepRoute | null {
    const preferredIds = [...(context.step.allowedNextStepIds ?? [])];
    if (context.finalStepId && !context.continuousLoop) preferredIds.push(context.finalStepId);
    if (context.failStepId) preferredIds.push(context.failStepId);
    const targetStepId = this.resolveSendTaskTargetStepId(context.steps, sendTask.targetStepId, preferredIds);
    if (!targetStepId) {
      if (context.strict) this.logger.warn(`send_task from step "${context.step.name}" has no targetStepId. send_task requires explicit targeting.`);
      return null;
    }
    if (targetStepId === context.finalStepId) {
      if (context.continuousLoop) {
        if (context.strict) this.logger.warn(`Continuous-loop line blocked send_task to Completed from step "${context.step.name}".`);
        return null;
      }
      return this.resolveFinalSendTaskRoute(sendTask, targetStepId, context);
    }
    if (targetStepId === context.failStepId) return this.resolveFailSendTaskRoute(sendTask, targetStepId, context);
    return this.resolveStandardSendTaskRoute(sendTask, targetStepId, context);
  }

  private isFromTerminalWorkStep(step: ExecutableAgencyStep): boolean {
    return step.completionMode === 'task_terminal' || step.completionMode === 'subagency_terminal' || step.terminalCapable === true;
  }

  private isTerminalTransitionAllowed(step: ExecutableAgencyStep, targetStepId: string, protocolVersion: number): boolean {
    return protocolVersion < 2 || this.isFromTerminalWorkStep(step) || Boolean(step.allowedNextStepIds?.includes(targetStepId));
  }

  private resolveFinalLabel(label: AgencyOutcomeLabel | string | null | undefined, fromTerminalWorkStep: boolean, strict: boolean): AgencyOutcomeLabel | null {
    const normalized = normalizeAgencyOutcomeLabel(label);
    if (normalized) return normalized;
    if (fromTerminalWorkStep) return 'concluído';
    if (strict) throw new Error(`Routing to "${AGENCY_FINAL_STEP_NAME}" requires label: cancelado, concluído or falha.`);
    return null;
  }

  private resolveFinalSendTaskRoute(
    sendTask: {
      instruction: string;
      label?: AgencyOutcomeLabel | string | null;
      observations?: string | null;
      artifacts?: string[] | null;
      verification?: string | null;
      walkthrough?: string | null;
    },
    targetStepId: string,
    context: { step: ExecutableAgencyStep; protocolVersion: number; strict: boolean },
  ): PendingStepRoute | null {
    if (!this.isTerminalTransitionAllowed(context.step, targetStepId, context.protocolVersion)) {
      if (context.strict) throw new Error('SEND_TASK_TERMINAL_TARGET: final transitions require the final work station.');
      return null;
    }
    const label = this.resolveFinalLabel(sendTask.label, this.isFromTerminalWorkStep(context.step), context.strict);
    return label ? { targetStepId, input: sendTask.instruction, instruction: sendTask.instruction, label, ...this.extractHandoffFields(sendTask) } : null;
  }

  private resolveFailSendTaskRoute(
    sendTask: {
      instruction: string;
      label?: AgencyOutcomeLabel | string | null;
      observations?: string | null;
      artifacts?: string[] | null;
      verification?: string | null;
      walkthrough?: string | null;
    },
    targetStepId: string,
    context: { step: ExecutableAgencyStep; protocolVersion: number; strict: boolean },
  ): PendingStepRoute | null {
    if (!this.isTerminalTransitionAllowed(context.step, targetStepId, context.protocolVersion)) {
      if (context.strict) throw new Error('SEND_TASK_TERMINAL_TARGET: failure transitions require the final work station.');
      return null;
    }
    const normalizedLabel = normalizeAgencyOutcomeLabel(sendTask.label);
    return {
      targetStepId,
      input: sendTask.instruction,
      instruction: sendTask.instruction,
      label: normalizedLabel ?? 'falha',
      ...this.extractHandoffFields(sendTask),
    };
  }

  private enqueueUnvisitedNeighbors(
    current: ExecutableAgencyStep | undefined,
    nextDist: number,
    byId: Map<string, ExecutableAgencyStep>,
    distances: Map<string, number>,
    queue: string[],
  ): void {
    if (!current || isTerminalStepKind(current.stepKind)) return;
    for (const nextId of current.allowedNextStepIds ?? []) {
      if (!byId.has(nextId) || distances.has(nextId)) continue;
      distances.set(nextId, nextDist);
      queue.push(nextId);
    }
  }

  private computeStepDistances(steps: ExecutableAgencyStep[], entryStepId: string | null): Map<string, number> {
    const distances = new Map<string, number>();
    const byId = new Map(steps.map((candidate) => [candidate.id, candidate]));
    if (!entryStepId || !byId.has(entryStepId)) return distances;
    const queue: string[] = [entryStepId];
    distances.set(entryStepId, 0);
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      this.enqueueUnvisitedNeighbors(byId.get(currentId), (distances.get(currentId) ?? 0) + 1, byId, distances, queue);
    }
    return distances;
  }

  private selectNonFeedbackDestinations(steps: ExecutableAgencyStep[], step: ExecutableAgencyStep, stepDistances: Map<string, number>): string[] {
    const destinations = step.allowedNextStepIds ?? [];
    if (step.returnStepId) return destinations.filter((id) => id !== step.returnStepId);
    return destinations.filter((id) => !this.isQualityGateFeedbackTarget(steps, id, step.id, stepDistances));
  }

  private resolveQualityGateForwardStepId(
    steps: ExecutableAgencyStep[],
    step: ExecutableAgencyStep,
    finalStepId: string | null,
    failStepId: string | null,
    stepDistances: Map<string, number>,
  ): string {
    const nonFeedback = this.selectNonFeedbackDestinations(steps, step, stepDistances);
    const dropFail = nonFeedback.length > 1 && Boolean(failStepId) && nonFeedback.includes(failStepId!);
    const forward = dropFail ? nonFeedback.filter((id) => id !== failStepId) : nonFeedback;
    if (forward.length === 1) return forward[0];
    if (forward.length === 0 && step.returnStepId && finalStepId) return finalStepId;
    throw new Error(`Quality gate "${step.name}" must have exactly one next station.`);
  }

  private resolveQualityGateRetryIndex(
    steps: ExecutableAgencyStep[],
    stepIndex: number,
    step: ExecutableAgencyStep,
    stepDistances: Map<string, number>,
  ): number {
    if (step.returnStepId) {
      const explicitIndex = steps.findIndex((candidate) => candidate.id === step.returnStepId);
      if (explicitIndex >= 0) return explicitIndex;
    }
    const retryId = (step.allowedNextStepIds ?? []).find((id) => this.isQualityGateFeedbackTarget(steps, id, step.id, stepDistances));
    return retryId ? steps.findIndex((candidate) => candidate.id === retryId) : stepIndex;
  }

  private shouldSkipOtherGateEdge(candidate: ExecutableAgencyStep, nextId: string, gateId: string, stepDistances: Map<string, number>): boolean {
    if (candidate.id === gateId || !isQualityGateStepKind(candidate.stepKind)) return false;
    if (candidate.returnStepId && nextId === candidate.returnStepId) return true;
    const candidateDist = stepDistances.get(candidate.id);
    const nextDist = stepDistances.get(nextId);
    return candidateDist !== undefined && nextDist !== undefined && nextDist <= candidateDist;
  }

  private isQualityGateFeedbackTarget(
    steps: ExecutableAgencyStep[],
    targetId: string,
    gateId: string,
    stepDistances: Map<string, number> = new Map(),
  ): boolean {
    const byId = new Map(steps.map((candidate) => [candidate.id, candidate]));
    const pending = [targetId];
    const visited = new Set<string>();
    while (pending.length) {
      const id = pending.pop()!;
      if (id === gateId) return true;
      if (visited.has(id)) continue;
      visited.add(id);
      const candidate = byId.get(id);
      if (!candidate || isTerminalStepKind(candidate.stepKind)) continue;
      for (const nextId of candidate.allowedNextStepIds ?? []) {
        if (this.shouldSkipOtherGateEdge(candidate, nextId, gateId, stepDistances)) continue;
        pending.push(nextId);
      }
    }
    return false;
  }
}
