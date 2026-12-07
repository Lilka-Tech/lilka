import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProjectRepository } from '@/server/lilka/projects/domain/repositories/project.repository';
import { ConversationResumeContract } from '@/server/lilka/triggers/domain/contracts/conversation-resume.contract';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';
import { EnvAdapter } from '@/server/shared/modules/env/env.adapter';
import { type ConversationRunSettlement, ConversationRunSettlementBus } from '@/server/shared/modules/runtime/conversation-run-settlement.bus';
import { buildGoalContinuationPrompt, buildGoalNoProgressPauseReason } from '@/server/shared/prompts/goal-continuation.prompt';
import type { GoalDocument, GoalProjectLocation, GoalTurnOutcome, GoalTurnTrigger } from '../types/goal.types';
import { GoalContextService } from './goal-context.service';
import { GoalFileService } from './goal-file.service';

const BOOT_RESUME_DELAY_MS = 3_000;

@Injectable()
export class GoalContinuationService implements OnApplicationBootstrap, OnApplicationShutdown {
  private unsubscribe?: () => void;
  private bootTimer?: NodeJS.Timeout;
  private stopped = false;
  private readonly advancing = new Set<string>();

  constructor(
    @InjectPinoLogger(GoalContinuationService.name)
    private readonly logger: PinoLogger,
    private readonly settlements: ConversationRunSettlementBus,
    private readonly resume: ConversationResumeContract,
    private readonly goals: GoalFileService,
    private readonly contexts: GoalContextService,
    private readonly projects: ProjectRepository,
    private readonly env: EnvAdapter,
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;
    this.unsubscribe = this.settlements.subscribe((event) => {
      void this.handleSettlement(event).catch((error) =>
        this.logger.warn(`Goal settlement handling failed for ${event.conversationId}: ${this.errorMessage(error)}`),
      );
    });
    if (this.env.nodeEnv === AppEnv.TEST || !this.env.goalBootResumeEnabled) return;
    this.bootTimer = setTimeout(() => {
      void this.resumePersistedGoals().catch((error) => this.logger.warn(`Goal boot resume failed: ${this.errorMessage(error)}`));
    }, BOOT_RESUME_DELAY_MS);
    this.bootTimer.unref?.();
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (this.bootTimer) clearTimeout(this.bootTimer);
    this.bootTimer = undefined;
  }

  /** Called by user status changes so a resumed goal starts immediately when the thread is idle. */
  resumeIfIdle(conversationId: string): void {
    void this.maybeContinue(conversationId).catch((error) => this.logger.warn(`Goal resume failed for ${conversationId}: ${this.errorMessage(error)}`));
  }

  private async handleSettlement(event: ConversationRunSettlement): Promise<void> {
    if (this.stopped || event.status === 'waiting_input') return;
    const loaded = await this.loadGoalContext(event.conversationId);
    if (!loaded) return;
    const { goal, project } = loaded;
    if (event.status === 'error') return this.handleError(event, goal, project);
    if (event.status === 'cancelled') return this.handleCancelled(event, goal, project);
    await this.handleCompletedRun(event, goal, project);
  }

  private async loadGoalContext(conversationId: string): Promise<{ goal: GoalDocument; project: GoalProjectLocation; agentId: string } | null> {
    const context = await this.contexts.resolve(conversationId).catch(() => null);
    if (!context) return null;
    const goal = await this.goals.read(context.project, conversationId);
    return goal ? { goal, project: context.project, agentId: context.agentId } : null;
  }

  private async handleCompletedRun(event: ConversationRunSettlement, goal: GoalDocument, project: GoalProjectLocation): Promise<void> {
    const trigger = this.turnTrigger(goal, event.runId);
    const noProgress = this.isAutomatic(trigger) && !event.toolActivity;
    const recorded = await this.goals.recordTurn({
      project,
      conversationId: event.conversationId,
      runId: event.runId,
      status: event.status,
      trigger,
      toolActivity: event.toolActivity,
      outcome: this.turnOutcome(goal.status, noProgress),
      pauseReason: noProgress ? buildGoalNoProgressPauseReason() : null,
    });
    if (!recorded || recorded.status !== 'active') return;
    if (noProgress) return this.pauseForNoProgress(project, event.conversationId);
    await this.maybeContinue(event.conversationId);
  }

  private async handleError(event: ConversationRunSettlement, goal: GoalDocument, project: GoalProjectLocation): Promise<void> {
    await this.goals.recordTurn({
      project,
      conversationId: event.conversationId,
      runId: event.runId,
      status: event.status,
      trigger: this.turnTrigger(goal, event.runId),
      toolActivity: event.toolActivity,
      outcome: 'error',
    });
    if (goal.status !== 'active') return;
    await this.goals.updateStatus({
      project,
      conversationId: event.conversationId,
      status: 'blocked',
      reason: `goal-run-error${event.errorCode ? `: ${event.errorCode}` : ''}`,
    });
  }

  private async handleCancelled(event: ConversationRunSettlement, goal: GoalDocument, project: GoalProjectLocation): Promise<void> {
    await this.goals.recordTurn({
      project,
      conversationId: event.conversationId,
      runId: event.runId,
      status: event.status,
      trigger: this.turnTrigger(goal, event.runId),
      toolActivity: event.toolActivity,
      outcome: 'paused',
    });
    if (goal.status !== 'active') return;
    await this.goals.updateStatus({
      project,
      conversationId: event.conversationId,
      status: 'paused',
      reason: 'interrupted',
    });
  }

  private async pauseForNoProgress(project: GoalProjectLocation, conversationId: string): Promise<void> {
    await this.goals.updateStatus({
      project,
      conversationId,
      status: 'paused',
      reason: buildGoalNoProgressPauseReason(),
    });
  }

  private async maybeContinue(conversationId: string): Promise<void> {
    if (this.stopped || this.advancing.has(conversationId)) return;
    this.advancing.add(conversationId);
    try {
      const context = await this.contexts.resolve(conversationId).catch(() => null);
      if (!context) return;
      const goal = await this.readActiveGoal(context.project, conversationId);
      if (!goal) return;
      if (await this.resume.queryActive(conversationId)) return;
      await this.startContinuation(context.project, conversationId, context.agentId, goal.objective);
    } finally {
      this.advancing.delete(conversationId);
    }
  }

  private async readActiveGoal(project: GoalProjectLocation, conversationId: string): Promise<GoalDocument | null> {
    const goal = await this.goals.read(project, conversationId);
    return goal?.status === 'active' ? goal : null;
  }

  private async startContinuation(project: GoalProjectLocation, conversationId: string, agentId: string, objective: string): Promise<void> {
    const [result, error] = await this.resume.start({
      conversationId,
      agentId,
      userPrompt: buildGoalContinuationPrompt(objective),
      lifecycleTrigger: 'goal',
    });
    if (error || !result) {
      await this.goals.updateStatus({
        project,
        conversationId,
        status: 'blocked',
        reason: `goal-continuation-failed: ${error?.message ?? 'unknown'}`,
      });
      return;
    }
    await this.goals.markRunStarted({ project, conversationId, runId: result.runId, trigger: 'goal' });
  }

  private async resumePersistedGoals(): Promise<void> {
    if (this.stopped) return;
    const projects = await this.projects.findAll();
    for (const project of projects) {
      if (this.stopped) return;
      if (!project.harnessSharingEnabled || project.harnessAdoptionStatus !== 'adopted') continue;
      const goals = await this.goals.list(project, 'active').catch((error) => {
        this.logger.warn(`Goal boot scan failed for project ${project.id}: ${this.errorMessage(error)}`);
        return [];
      });
      for (const goal of goals) {
        if (this.stopped) return;
        await this.maybeContinue(goal.conversationId);
      }
    }
  }

  private isAutomatic(trigger: GoalTurnTrigger): boolean {
    return trigger === 'goal' || trigger === 'start';
  }

  private turnTrigger(goal: Pick<GoalDocument, 'lastRunId' | 'lastRunTrigger'>, runId: string): GoalTurnTrigger {
    if (goal.lastRunId === runId && goal.lastRunTrigger) return goal.lastRunTrigger;
    return 'user';
  }

  private turnOutcome(status: string, noProgress: boolean): GoalTurnOutcome {
    if (status === 'completed') return 'completed';
    if (status === 'blocked') return 'blocked';
    if (status === 'paused') return 'paused';
    if (status === 'stopped') return 'stopped';
    if (noProgress) return 'no-progress';
    return 'continue';
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
