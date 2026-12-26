import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import {
  MIN_TERMINAL_WALKTHROUGH_CHARS,
  normalizeAgencyOutcomeLabel,
  validateSendTaskRoute,
} from '@/server/lilka/messages/domain/services/send-task-route-validation';
import { ExecutionTraceService } from '@/server/lilka/messages/journal/application/services/execution-trace.service';
import type { AgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { isFailStepKind, isFinalStepKind, isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { MessageContract } from '../contracts/message.contract';
import { TaskLifecycleNotifierContract } from '../contracts/task-lifecycle-notifier.contract';
import type { TaskEntity } from '../entities/task.entity';
import { TaskRepository } from '../repositories/task.repository';
import { formatPreviousStationHandoff } from '../services/station-handoff-evidence.helper';
import { TaskLiveEventService } from '../services/task-live-event.service';
import type { PendingHumanGateDestination, PendingHumanGateState, PendingResumeRoute, StepExecutionRecord } from '../types/task.types';
import { ExecuteTaskUseCase } from './execute-task.use-case';

export type ResolveHumanGateInput = {
  taskId: string;
  targetStepId: string;
  instruction: string;
  observations?: string | null;
  artifacts?: string[] | null;
  verification?: string | null;
  walkthrough?: string | null;
  label?: AgencyOutcomeLabel | string | null;
  reviewerName?: string | null;
};

function trimOptional(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function normalizeArtifacts(entries: string[] | null | undefined): string[] | undefined {
  if (!Array.isArray(entries)) return undefined;
  const normalized = [...new Set(entries.map((entry) => trimOptional(entry)).filter((entry): entry is string => Boolean(entry)))];
  return normalized.length > 0 ? normalized : undefined;
}

function resolveTerminalLabel(
  rawLabel: AgencyOutcomeLabel | string | null | undefined,
  gate: PendingHumanGateState,
  target: PendingHumanGateDestination | undefined,
  resolvedStepId: string,
): AgencyOutcomeLabel | undefined {
  const explicit = normalizeAgencyOutcomeLabel(rawLabel);
  if (explicit) return explicit;
  if (resolvedStepId === gate.finalStepId || isFinalStepKind(target?.stepKind)) return 'concluído';
  if (resolvedStepId === gate.failStepId || isFailStepKind(target?.stepKind)) return 'falha';
  return undefined;
}

function resolveTerminalWalkthrough(
  rawWalkthrough: string | null | undefined,
  gate: PendingHumanGateState,
  instruction: string,
  isCompletingLine: boolean,
): string | undefined {
  const explicit = trimOptional(rawWalkthrough);
  if (explicit) return explicit;
  if (!isCompletingLine) return undefined;
  const suggested = trimOptional(gate.suggestedWalkthrough);
  if (suggested && suggested.length >= MIN_TERMINAL_WALKTHROUGH_CHARS) return suggested;
  if (instruction.length >= MIN_TERMINAL_WALKTHROUGH_CHARS) return instruction;
  return `Approved by human reviewer at ${gate.stepName}: ${instruction}`;
}

@Injectable()
export class ResolveHumanGateUseCase {
  constructor(
    @InjectPinoLogger(ResolveHumanGateUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repo: TaskRepository,
    private readonly liveEvents: TaskLiveEventService,
    private readonly executeTaskUseCase: ExecuteTaskUseCase,
    private readonly taskLifecycleNotifier: TaskLifecycleNotifierContract,
    @Optional() private readonly messageService?: MessageContract,
    @Optional() private readonly executionTraces?: ExecutionTraceService,
  ) {}

  async execute(input: ResolveHumanGateInput): Promise<TaskEntity> {
    const task = await this.repo.findById(input.taskId);
    if (!task) throw new NotFoundException(`Task "${input.taskId}" not found.`);
    if (task.status !== TaskStatus.WAITING_HUMAN || !task.pendingHumanGate) {
      throw new ConflictException(`Task "${input.taskId}" is not waiting at a human gate (current status: ${task.status}).`);
    }

    const instruction = input.instruction?.trim() ?? '';
    if (!instruction) {
      throw new BadRequestException('send_task instruction is required to resolve a human gate.');
    }

    const gate = task.pendingHumanGate;
    const catalog = gate.destinations.map((dest) => ({ id: dest.id, name: dest.name }));
    const observations = trimOptional(input.observations);
    const artifacts = normalizeArtifacts(input.artifacts);
    const verification = trimOptional(input.verification);
    const reviewerName = trimOptional(input.reviewerName) ?? 'Human';

    // Pre-resolve target so we can default label & walkthrough smoothly for terminal selections
    const preValidation = validateSendTaskRoute({
      completionMode: gate.completionMode,
      finalStepId: gate.finalStepId,
      failStepId: gate.failStepId,
      allowedNextStepIds: gate.allowedNextStepIds,
      targetStepId: input.targetStepId,
      label: input.label ?? 'concluído',
      walkthrough: trimOptional(input.walkthrough) ?? gate.suggestedWalkthrough ?? instruction.padEnd(MIN_TERMINAL_WALKTHROUGH_CHARS, '.'),
      requireTerminalWalkthrough: false,
      catalog,
    });
    if (!preValidation.success) {
      throw new BadRequestException(preValidation.error);
    }

    const resolvedStepId = preValidation.resolvedStepId;
    const matchedDest = gate.destinations.find((dest) => dest.id === resolvedStepId);
    const targetsFinal = Boolean(gate.finalStepId && resolvedStepId === gate.finalStepId) || isFinalStepKind(matchedDest?.stepKind);
    const targetsFail = Boolean(gate.failStepId && resolvedStepId === gate.failStepId) || isFailStepKind(matchedDest?.stepKind);
    const targetsTerminal = targetsFinal || targetsFail || isTerminalStepKind(matchedDest?.stepKind);
    const label = resolveTerminalLabel(input.label, gate, matchedDest, resolvedStepId);
    const isCompletingLine = targetsFinal && label === 'concluído' && gate.completionMode !== 'subagency_terminal';
    const walkthrough = resolveTerminalWalkthrough(input.walkthrough, gate, instruction, isCompletingLine);

    const validation = validateSendTaskRoute({
      completionMode: gate.completionMode,
      finalStepId: gate.finalStepId,
      failStepId: gate.failStepId,
      allowedNextStepIds: gate.allowedNextStepIds,
      targetStepId: resolvedStepId,
      label,
      walkthrough,
      requireTerminalWalkthrough: isCompletingLine,
      catalog,
    });
    if (!validation.success) {
      throw new BadRequestException(validation.error);
    }

    const resolvedAt = new Date().toISOString();
    const isChangesRequested = Boolean(matchedDest?.isReturn || targetsFail || label === 'falha' || label === 'cancelado');
    const updatedExecutions: StepExecutionRecord[] = (task.stepExecutions ?? []).map((record) => {
      const matchesVisit = gate.visitId ? record.visitId === gate.visitId : record.stepId === gate.stepId && (record.attempt ?? 1) === gate.attempt;
      if (!matchesVisit) return record;
      return {
        ...record,
        agentName: reviewerName,
        output: instruction,
        status: 'completed',
        completedAt: resolvedAt,
        observations: observations ?? null,
        artifacts: artifacts ?? null,
        verification: verification ?? null,
        walkthrough: walkthrough ?? null,
        validation: {
          status: isChangesRequested ? 'changes_requested' : 'approved',
          feedback: instruction,
          updatedAt: resolvedAt,
        },
      };
    });

    const completedStepIds = [...new Set([...(task.completedStepIds ?? []), gate.stepId])];
    const formattedInput = targetsTerminal
      ? instruction
      : formatPreviousStationHandoff({
          fromStationName: gate.stepName,
          instruction,
          observations,
          artifacts,
          verification,
        });

    const pendingResumeRoute: PendingResumeRoute = {
      agencyId: gate.agencyId,
      invocationPath: gate.invocationPath.map((scope) => ({ ...scope })),
      targetStepId: resolvedStepId,
      input: formattedInput,
      instruction,
      label,
      observations: observations ?? null,
      artifacts: artifacts ?? null,
      verification: verification ?? null,
      walkthrough: walkthrough ?? null,
      resolvedAt,
      resolvedBy: reviewerName,
    };

    const claimPatch = {
      stepId: resolvedStepId,
      completedStepIds,
      stepExecutions: updatedExecutions,
      pendingResumeRoute,
    };

    if (this.repo.claimHumanGateResolution) {
      const claimed = await this.repo.claimHumanGateResolution(task.id, claimPatch);
      if (!claimed) {
        throw new ConflictException(`Human gate for task "${task.id}" was already resolved or cancelled.`);
      }
    } else {
      await this.repo.update({
        id: task.id,
        status: TaskStatus.PENDING,
        pendingHumanGate: null,
        ...claimPatch,
      });
    }

    try {
      await this.messageService?.recordHumanGateHandoff?.({
        taskId: task.id,
        stepId: gate.stepId,
        targetStepId: resolvedStepId,
        instruction,
        observations: observations ?? null,
        artifacts: artifacts ?? null,
        verification: verification ?? null,
        walkthrough: walkthrough ?? null,
        label: label ?? null,
        reviewerName,
      });
    } catch (error) {
      this.logger.warn(`Failed to record human gate handoff message for task ${task.id}: ${error instanceof Error ? error.message : String(error)}`);
    }

    try {
      await this.executionTraces?.appendTaskEvent(task.id, {
        type: 'task.human_gate.resolved',
        actorType: 'user',
        source: 'step',
        payload: {
          taskId: task.id,
          stepId: gate.stepId,
          stepName: gate.stepName,
          targetStepId: resolvedStepId,
          targetStepName: matchedDest?.name ?? resolvedStepId,
          label: label ?? null,
          reviewerName,
        },
      });
    } catch (error) {
      this.logger.warn(`Failed to trace human gate resolution for task ${task.id}: ${error instanceof Error ? error.message : String(error)}`);
    }

    this.liveEvents.publish(task.id, {
      source: 'step',
      kind: 'step.completed',
      type: 'step-done',
      taskId: task.id,
      stepId: gate.stepId,
      stepName: gate.stepName,
      agentName: reviewerName,
      attempt: gate.attempt,
    });

    const refreshed = (await this.repo.findById(task.id)) ?? {
      ...task,
      status: TaskStatus.PENDING,
      pendingHumanGate: null,
      ...claimPatch,
    };
    await this.taskLifecycleNotifier.notifyUpdated(refreshed);
    this.liveEvents.publishTask(refreshed);

    this.executeTaskUseCase.execute(task.id).catch((err) => {
      const stack = err instanceof Error ? err.stack || err.message : String(err);
      this.logger.error(`Resumed execution error for task ${task.id}: ${stack}`, err);
    });

    return refreshed;
  }
}
