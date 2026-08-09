import { Injectable } from '@nestjs/common';
import { StepRepository } from '../repositories/step.repository';

export type ParallelTaskDefinition = { id?: string; name: string; description: string; agentId: string; maxRetries?: number };

/** Persists the agent children that make one step execute concurrently. */
@Injectable()
export class ParallelStepTopologyService {
  constructor(private readonly stepRepository: StepRepository) {}

  async replaceParallelAgents(parentId: string, agentIds: string[]): Promise<void> {
    await this.replaceParallelTasks(
      parentId,
      agentIds.map((agentId, index) => ({
        name: `Tarefa paralela ${index + 1}`,
        description: 'Descreva a responsabilidade específica desta tarefa.',
        agentId,
      })),
    );
  }

  async replaceParallelTasks(parentId: string, tasks: ParallelTaskDefinition[]): Promise<void> {
    if (tasks.length < 2) throw new Error('An execution-parallel step needs at least two tasks.');
    const parent = await this.stepRepository.findById(parentId);
    if (!parent) return;
    const children = (await this.stepRepository.findChildrenByParentId(parent.id)).sort((left, right) => left.order - right.order);

    for (const [index, task] of tasks.entries()) {
      const child = task.id ? children.find((candidate) => candidate.id === task.id) : children[index];
      if (child) {
        await this.stepRepository.update({
          id: child.id,
          parentId: parent.id,
          agentId: task.agentId,
          subAgencyId: null,
          name: task.name,
          description: task.description,
          order: index,
          allowedNextStepIds: [],
          maxRetries: task.maxRetries ?? parent.maxRetries,
        });
      } else {
        await this.stepRepository.create({
          agencyId: parent.agencyId,
          parentId: parent.id,
          agentId: task.agentId,
          name: task.name,
          description: task.description,
          order: index,
          allowedNextStepIds: [],
          maxRetries: task.maxRetries ?? parent.maxRetries,
        });
      }
    }
    const retainedChildIds = new Set(tasks.map((task, index) => task.id ?? children[index]?.id).filter((id): id is string => Boolean(id)));
    await Promise.all(children.filter((child) => !retainedChildIds.has(child.id)).map((child) => this.stepRepository.delete(child.id)));
  }

  async clearParallelAgents(parentId: string): Promise<void> {
    const children = await this.stepRepository.findChildrenByParentId(parentId);
    await Promise.all(children.map((child) => this.stepRepository.delete(child.id)));
  }
}
