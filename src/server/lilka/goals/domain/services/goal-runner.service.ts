import { Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { TaskRepository } from '@/server/lilka/tasks/domain/repositories/task.repository';
import { CreateTaskUseCase } from '@/server/lilka/tasks/domain/use-cases/create-task.use-case';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { TaskType } from '@/server/shared/enums/workflows/task-type.enum';
import type { GoalEntity, GoalIterationRecord } from '../entities/goal.entity';
import { GoalRepository } from '../repositories/goal.repository';
import { GoalOutputEvaluator } from './goal-output-evaluator.service';

@Injectable()
export class GoalRunnerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly advancing = new Set<string>();
  private interval: NodeJS.Timeout | null = null;

  constructor(
    private readonly goalRepository: GoalRepository,
    private readonly createTaskUseCase: CreateTaskUseCase,
    private readonly taskRepository: TaskRepository,
    private readonly evaluator: GoalOutputEvaluator,
    @InjectPinoLogger(GoalRunnerService.name)
    private readonly logger: PinoLogger,
  ) {}

  onApplicationBootstrap(): void {
    this.interval = setInterval(() => {
      this.tick().catch((error) => this.logger.error(`Goal runner tick failed: ${error instanceof Error ? error.stack || error.message : String(error)}`));
    }, 5000);
    this.interval.unref?.();
  }

  onApplicationShutdown(): void {
    if (this.interval) clearInterval(this.interval);
  }

  async start(goalId: string): Promise<GoalEntity | null> {
    const goal = await this.goalRepository.findById(goalId);
    if (!goal) return null;
    if (goal.status === 'paused') {
      await this.goalRepository.update({ id: goal.id, status: 'active' });
    }
    return this.advance(goal.id);
  }

  async tick(): Promise<void> {
    const goals = await this.goalRepository.findRunnable();
    for (const goal of goals) {
      await this.advance(goal.id);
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
          return this.goalRepository.update({
            id: goal.id,
            status: 'failed',
            lastDecisionReason: `Loop limit reached before creating a new iteration (${goal.iterationCount}/${goal.maxIterations}).`,
          });
        }
        return this.createNextIteration(goal, this.buildInitialInput(goal));
      }

      const task = await this.taskRepository.findById(goal.currentTaskId);
      if (!task) {
        return this.goalRepository.update({
          id: goal.id,
          status: 'blocked',
          lastDecisionReason: `Current task ${goal.currentTaskId} was not found.`,
        });
      }

      if (task.status === TaskStatus.PENDING || task.status === TaskStatus.RUNNING) return goal;

      const iterations = this.markCurrentIteration(goal, task.status, task.output ?? null);
      if (task.status === TaskStatus.CANCELLED) {
        return this.goalRepository.update({
          id: goal.id,
          status: 'cancelled',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations,
          lastDecisionReason: `Task ${task.id} was cancelled.`,
        });
      }

      if (task.status === TaskStatus.FAILED) {
        return this.goalRepository.update({
          id: goal.id,
          status: 'blocked',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations,
          lastDecisionReason: `Task ${task.id} failed.`,
          summary: task.output ?? goal.summary,
        });
      }

      const decision = this.evaluator.evaluate(task.output);
      const decidedIterations = this.markCurrentIteration(goal, task.status, task.output ?? null, decision.decision);
      if (decision.decision === 'complete') {
        return this.goalRepository.update({
          id: goal.id,
          status: 'completed',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations: decidedIterations,
          summary: decision.summary ?? task.output ?? goal.summary,
          lastDecisionReason: decision.reason,
        });
      }
      if (decision.decision === 'blocked' || decision.decision === 'failed') {
        return this.goalRepository.update({
          id: goal.id,
          status: decision.decision === 'failed' ? 'failed' : 'blocked',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations: decidedIterations,
          summary: decision.summary ?? task.output ?? goal.summary,
          lastDecisionReason: decision.reason,
        });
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
        return this.goalRepository.update({
          id: goal.id,
          status: 'failed',
          currentTaskId: null,
          lastTaskId: task.id,
          iterations: decidedIterations,
          summary: updatedGoal.summary,
          lastDecisionReason: `Loop limit reached (${goal.iterationCount}/${goal.maxIterations}) without completion.`,
        });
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
      return this.goalRepository.update({ id: goal.id, status: 'blocked', lastDecisionReason: 'Failed to create the next goal task.' });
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

    return this.goalRepository.update({
      id: goal.id,
      status: 'active',
      currentTaskId: task.id,
      lastTaskId: task.id,
      iterationCount: nextIteration,
      iterations,
      summary: goal.summary ?? null,
      lastDecisionReason: `Created iteration ${nextIteration}/${goal.maxIterations}.`,
    });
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
