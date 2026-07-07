import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { GoalEntity, GoalIterationRecord } from '../entities/goal.entity';
import { GoalRepository } from '../repositories/goal.repository';
import { GoalEventService } from './goal-event.service';
import { GoalOutputEvaluator } from './goal-output-evaluator.service';

@Injectable()
export class GoalRunnerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly advancing = new Set<string>();
  private abortController: AbortController | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly goalRepository: GoalRepository,
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly taskRepository: TaskRepository,
    private readonly evaluator: GoalOutputEvaluator,
    private readonly goalEvents: GoalEventService,
    @InjectPinoLogger(GoalRunnerService.name)
    private readonly logger: PinoLogger,
  ) {}

  onApplicationBootstrap(): void {
    this.abortController = new AbortController();
    void this.runEventLoop(this.abortController.signal);
    void this.bootstrapActiveGoals();
    // Watchdog: periodically check if active goals' tasks have completed (fallback for missed events)
    this.watchdogTimer = setInterval(() => {
      this.checkPendingTasks().catch((err) => this.logger.error(`Watchdog error: ${err instanceof Error ? err.message : String(err)}`));
    }, 30_000);
    this.watchdogTimer.unref?.();
  }

  onApplicationShutdown(): void {
    this.abortController?.abort();
    this.abortController = null;
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = null;
  }

  async start(goalId: string): Promise<GoalEntity | null> {
    const goal = await this.goalRepository.findById(goalId);
    if (!goal) return null;
    if (goal.status === 'paused') {
      await this.goalRepository.update({ id: goal.id, status: 'active' });
    }
    this.goalEvents.notifyAdvanceNeeded(goalId);
    return this.goalRepository.findById(goalId);
  }

  private async bootstrapActiveGoals(): Promise<void> {
    try {
      const active = await this.goalRepository.findRunnable();
      for (const goal of active) {
        this.goalEvents.notifyAdvanceNeeded(goal.id);
      }
      if (active.length > 0) {
        this.logger.info(`Bootstrap: ${active.length} active goals queued for advance`);
      }
    } catch (error) {
      this.logger.error(`Bootstrap failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async runEventLoop(signal: AbortSignal): Promise<void> {
    try {
      for await (const event of this.goalEvents.subscribe(signal)) {
        if (event.type === 'goal.advance-needed') {
          await this.advance(event.goalId);
        }
      }
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        this.logger.error(`Event loop error: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private async checkPendingTasks(): Promise<void> {
    const active = await this.goalRepository.findRunnable();
    const withTasks = active.filter((goal) => goal.currentTaskId);
    for (const goal of withTasks) {
      this.goalEvents.notifyAdvanceNeeded(goal.id);
    }
  }

  async advance(goalId: string): Promise<GoalEntity | null> {
    if (this.advancing.has(goalId)) return this.goalRepository.findById(goalId);
    this.advancing.add(goalId);
    try {
      const goal = await this.goalRepository.findById(goalId);
      if (!goal || goal.status !== 'active') return goal;

      if (!goal.currentTaskId) {
        if (goal.iterationCount >= goal.maxIterations) {
          const updated = await this.goalRepository.update({
            id: goal.id,
            status: 'failed',
            lastDecisionReason: `Loop limit reached before creating a new iteration (${goal.iterationCount}/${goal.maxIterations}).`,
          });
          if (updated) this.goalEvents.notifyUpdated(updated);
          return updated;
        }
        return this.createNextIteration(goal, this.buildInitialInput(goal));
      }

      const task = await this.taskRepository.findById(goal.currentTaskId);
      if (!task) {
        const updated = await this.goalRepository.update({
          id: goal.id,
          status: 'blocked',
          lastDecisionReason: `Current task ${goal.currentTaskId} was not found.`,
        });
        if (updated) this.goalEvents.notifyUpdated(updated);
        return updated;
      }

      if (task.status === TaskStatus.PENDING || task.status === TaskStatus.RUNNING) return goal;

      const iterations = this.markCurrentIteration(goal, task.status, task.output ?? null);
      if (task.status === TaskStatus.CANCELLED) {
        const updated = await this.goalRepository.update({
          id: goal.id,
          status: 'cancelled',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations,
          lastDecisionReason: `Task ${task.id} was cancelled.`,
        });
        if (updated) this.goalEvents.notifyUpdated(updated);
        return updated;
      }

      if (task.status === TaskStatus.FAILED) {
        const updated = await this.goalRepository.update({
          id: goal.id,
          status: 'blocked',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations,
          lastDecisionReason: `Task ${task.id} failed.`,
          summary: task.output ?? goal.summary,
        });
        if (updated) this.goalEvents.notifyUpdated(updated);
        return updated;
      }

      const decision = this.evaluator.evaluate(task.output);
      const decidedIterations = this.markCurrentIteration(goal, task.status, task.output ?? null, decision.decision);
      if (decision.decision === 'complete') {
        const updated = await this.goalRepository.update({
          id: goal.id,
          status: 'completed',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations: decidedIterations,
          summary: decision.summary ?? task.output ?? goal.summary,
          lastDecisionReason: decision.reason,
        });
        if (updated) this.goalEvents.notifyUpdated(updated);
        return updated;
      }
      if (decision.decision === 'blocked' || decision.decision === 'failed') {
        const updated = await this.goalRepository.update({
          id: goal.id,
          status: decision.decision === 'failed' ? 'failed' : 'blocked',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations: decidedIterations,
          summary: decision.summary ?? task.output ?? goal.summary,
          lastDecisionReason: decision.reason,
        });
        if (updated) this.goalEvents.notifyUpdated(updated);
        return updated;
      }

      const updatedGoal = {
        ...goal,
        lastTaskId: task.id,
        currentTaskId: null,
        iterations: decidedIterations,
        summary: decision.summary ?? task.output ?? goal.summary,
        lastDecisionReason: decision.reason,
      };

      if (goal.iterationCount >= goal.maxIterations) {
        const updated = await this.goalRepository.update({
          id: goal.id,
          status: 'failed',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations: decidedIterations,
          summary: updatedGoal.summary,
          lastDecisionReason: `Loop limit reached (${goal.iterationCount}/${goal.maxIterations}) without completion.`,
        });
        if (updated) this.goalEvents.notifyUpdated(updated);
        return updated;
      }

      return this.createNextIteration(updatedGoal, this.buildFollowUpInput(updatedGoal, task.output ?? ''));
    } finally {
      this.advancing.delete(goalId);
    }
  }

  private async createNextIteration(goal: GoalEntity, input: string): Promise<GoalEntity | null> {
    const nextIteration = goal.iterationCount + 1;
    const task = await this.createTaskUseCase.execute({
      type: goal.executorType === 'agency' ? TaskType.AGENCY : TaskType.AGENT,
      agencyId: goal.executorType === 'agency' ? (goal.agencyId ?? undefined) : undefined,
      agentId: goal.executorType === 'agent' ? (goal.agentId ?? undefined) : undefined,
      input,
      context: goal.context ?? undefined,
    });
    if (!task) {
      const updated = await this.goalRepository.update({ id: goal.id, status: 'blocked', lastDecisionReason: 'Failed to create the next goal task.' });
      if (updated) this.goalEvents.notifyUpdated(updated);
      return updated;
    }

    const iterations = [
      ...(goal.iterations ?? []),
      {
        taskId: task.id,
        iteration: nextIteration,
        status: 'created',
        createdAt: new Date().toISOString(),
      } satisfies GoalIterationRecord,
    ];

    const updated = await this.goalRepository.update({
      id: goal.id,
      status: 'active',
      currentTaskId: task.id,
      lastTaskId: task.id,
      iterationCount: nextIteration,
      iterations,
      summary: goal.summary ?? null,
      lastDecisionReason: `Created iteration ${nextIteration}/${goal.maxIterations}.`,
    });
    if (updated) this.goalEvents.notifyUpdated(updated);
    return updated;
  }

  private markCurrentIteration(goal: GoalEntity, taskStatus: string, output: string | null, decision?: GoalIterationRecord['decision']): GoalIterationRecord[] {
    const iterations = [...(goal.iterations ?? [])];
    const index = iterations.findIndex((iteration) => iteration.taskId === goal.currentTaskId);
    if (index === -1) return iterations;
    iterations[index] = {
      ...iterations[index],
      status: taskStatus === TaskStatus.COMPLETED ? 'completed' : taskStatus === TaskStatus.CANCELLED ? 'cancelled' : 'failed',
      output,
      decision,
      completedAt: new Date().toISOString(),
    };
    return iterations;
  }

  private buildInitialInput(goal: GoalEntity): string {
    return [
      `Meta: ${goal.title}`,
      '',
      'Objetivo:',
      goal.objective,
      '',
      'Critérios de sucesso:',
      goal.successCriteria?.trim() || 'Determine se o objetivo foi atingido com base no resultado produzido.',
      '',
      'Condições de parada:',
      goal.stopConditions?.trim() || 'Pare se não houver progresso razoável, se faltar informação crítica ou se o limite de loops for atingido.',
      '',
      `Limite obrigatório de loops: ${goal.maxIterations}`,
      '',
      'Ao final da resposta, inclua exatamente estes campos em linhas separadas:',
      'goal_status: continue | complete | blocked',
      'goal_summary: resumo curto do estado atual da meta',
    ].join('\n');
  }

  private buildFollowUpInput(goal: GoalEntity, previousOutput: string): string {
    return [
      this.buildInitialInput(goal),
      '',
      `Iteração atual: ${(goal.iterationCount ?? 0) + 1}/${goal.maxIterations}`,
      '',
      'Resumo acumulado:',
      goal.summary?.trim() || 'Sem resumo acumulado.',
      '',
      'Saída da iteração anterior:',
      previousOutput,
      '',
      'Continue a partir do estado anterior. Se a meta já foi atingida, marque goal_status: complete.',
    ].join('\n');
  }
}
