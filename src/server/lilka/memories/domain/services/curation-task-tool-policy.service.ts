import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CurationStageSchema, curationStageTools } from '@/server/lilka/steps/domain/curation-stage';
import { StepEntity } from '@/server/lilka/steps/domain/entities/step.entity';
import { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import { CurationSourceAccessService } from './curation-source-access.service';
import { HistoryReassessmentService } from './history-reassessment.service';

/** Intersection with agent permissions, never a grant. Resolved from the
 * persisted task so prompts and captured content cannot select a capability set. */
@Injectable()
export class CurationTaskToolPolicyService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly sources: CurationSourceAccessService,
    private readonly reassessment: HistoryReassessmentService,
  ) {}

  async assertDispatch(taskId: string | undefined, name: string, expectedStepId?: string): Promise<void> {
    if (!taskId) throw new Error('Curation dispatch requires a task');
    if (expectedStepId) {
      const task = await this.db.getRepository(TaskEntity).findOneBy({ id: taskId });
      if (task?.stepId !== expectedStepId) throw new Error('Curation execution step changed');
    }
    const allowed = await this.allowedTools(taskId);
    if (!allowed || !allowed.has(name)) throw new Error('Tool is not authorized for this curation stage');
  }

  async allowedTools(taskId?: string): Promise<ReadonlySet<string> | null> {
    if (!taskId) return null;
    const task = await this.db.getRepository(TaskEntity).findOneBy({ id: taskId });
    if (!task) throw new Error('Active task not found');
    if (!task.triggerExecution?.curation) return null;
    if (task.status !== 'running') throw new Error('Curation tools require a running task');
    const common = ['read_trigger_source', 'read_curation_sources', 'send_task'];
    if (task.triggerExecution.curation.reassessment) {
      await this.reassessment.authorizeTask(taskId);
      return new Set([...common, 'read_reassessment_record', 'publish_reassessment_decision']);
    }
    const { batch } = await this.sources.authorize(taskId);
    const binding = task.triggerExecution.curation.stageBindings?.find((item) => item.stepId === task.stepId);
    if (!binding || binding.agencyId !== task.agencyId) throw new Error('Curation execution requires its approved stage snapshot');
    if (task.triggerExecution.curation.engineRunId && binding.stage === 'summary') return new Set(common);
    if (task.triggerExecution.curation.engineRunId)
      return new Set([
        ...common,
        'list_operational_memory_tools',
        'read_operational_memory',
        ...(binding.stage === 'operational' ? ['publish_memory_candidates'] : []),
      ]);
    if (task.stepId) {
      const step = await this.db.getRepository(StepEntity).findOneBy({ id: task.stepId as StepEntity['id'] });
      if (!step || step.agencyId !== task.agencyId) throw new Error('Curation step ownership changed');
      if (
        binding.agentId &&
        (step.agent?.id !== binding.agentId ||
          step.agent?.model?.id !== binding.modelId ||
          createHash('sha256')
            .update(step.agent?.systemPrompt ?? '')
            .digest('hex') !== binding.agentPromptDigest)
      )
        throw new Error('Frozen engine executor changed');
      if (step.curationStage != null) {
        const stage = CurationStageSchema.parse(step.curationStage);
        if (binding.stage !== stage) throw new Error('Curation stage changed after execution approval');
        if ((stage === 'chronicle') !== (batch.purpose === 'chronicle')) throw new Error('Curation stage does not match batch purpose');
        if (task.triggerExecution.curation.engineRunId)
          return new Set([
            ...common,
            'list_operational_memory_tools',
            'read_operational_memory',
            ...(binding.stage === 'operational' ? ['publish_memory_candidates'] : []),
          ]);
        return curationStageTools(stage);
      }
    }
    throw new Error('Curation execution stage is no longer configured');
  }
}
