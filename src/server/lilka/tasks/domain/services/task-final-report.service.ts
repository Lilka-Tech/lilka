import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import { loadAiRuntime } from '@/server/shared/modules/ai/ai-runtime';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { TaskEntity } from '../entities/task.entity';
import { buildTaskFinalReportFallback, type GenerateFinalReportInput } from './task-final-report.helpers';

export type { GenerateFinalReportInput, WorktreeFinalReportGitState, WorktreeFinalReportInfo } from './task-final-report.helpers';
export { buildTaskFinalReportFallback } from './task-final-report.helpers';

const FINAL_REPORT_SYSTEM_PROMPT = `You write concise final execution reports for Lilka coding tasks that ran in an isolated git worktree.

Return Markdown only. Structure:
- ## Resumo
- ## Alterações no repositório
- ## Resultado da execução
- ## Próximos passos (if applicable)

Be factual, use Portuguese, and do not invent changes that are not supported by the provided context.`;

@Injectable()
export class TaskFinalReportService {
  constructor(
    private readonly aiPort: AiPort,
    @InjectRepository(AgentEntity)
    private readonly agentRepo: Repository<AgentEntity>,
    @InjectPinoLogger(TaskFinalReportService.name)
    private readonly logger: PinoLogger,
  ) {}

  async generateFinalReport(input: GenerateFinalReportInput): Promise<string> {
    const agentId = this.resolveLastStepAgentId(input.task);
    if (!agentId) {
      return buildTaskFinalReportFallback(input);
    }

    const agent = await this.agentRepo.findOne({ where: { id: agentId }, relations: ['model', 'model.provider'] });
    if (!agent?.model) {
      this.logger.warn(`Task ${input.task.id} final report skipped LLM: agent ${agentId} has no model`);
      return buildTaskFinalReportFallback(input);
    }

    try {
      const { generateText } = await loadAiRuntime();
      const model = await this.aiPort.getModelInstanceAsync(this.toAiModelConfig(agent.model));
      const result = await generateText({
        model,
        system: FINAL_REPORT_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: this.buildPrompt(input, agent) }],
        maxOutputTokens: 2048,
        temperature: 0.2,
      });
      const text = result.text.trim();
      return text || buildTaskFinalReportFallback(input);
    } catch (error) {
      this.logger.warn(`Task ${input.task.id} final report LLM failed, using fallback: ${error}`);
      return buildTaskFinalReportFallback(input);
    }
  }

  buildFallbackReport(input: GenerateFinalReportInput): string {
    return buildTaskFinalReportFallback(input);
  }

  private resolveLastStepAgentId(task: TaskEntity): UUID | null {
    const executions = task.stepExecutions ?? [];
    for (let i = executions.length - 1; i >= 0; i -= 1) {
      if (executions[i].agentId) return executions[i].agentId as UUID;
    }
    return (task.agentId as UUID | null) ?? null;
  }

  private buildPrompt(input: GenerateFinalReportInput, agent: AgentEntity): string {
    const steps = (input.task.stepExecutions ?? [])
      .filter((record) => record.status === 'completed' || record.status === 'failed')
      .map((record) => `- ${record.stepName} (${record.status})${record.output?.trim() ? `: ${record.output.trim().slice(0, 400)}` : ''}`)
      .join('\n');

    return [
      `Agente: ${agent.name}`,
      `Task ID: ${input.task.id}`,
      `Status final: ${input.terminalStatus}`,
      `Branch: ${input.worktreeInfo.branch}`,
      `Base branch: ${input.worktreeInfo.baseBranch}`,
      `Repositório: ${input.worktreeInfo.repoPath}`,
      `Worktree: ${input.worktreeInfo.path}`,
      `HEAD SHA: ${input.gitState.headSha}`,
      `Workspace contém mudanças: ${input.gitState.committed ? 'sim' : 'não'}`,
      '',
      '## Entrada da task',
      input.task.input?.trim() || '(vazia)',
      '',
      '## Saída da execução',
      input.executionOutput?.trim() || '(vazia)',
      '',
      '## Passos executados',
      steps || '(nenhum passo registrado)',
    ].join('\n');
  }

  private toAiModelConfig(model: ModelEntity): AiModelConfig {
    return {
      name: model.name,
      provider: {
        name: model.provider?.name ?? '',
        apiKey: model.provider?.apiKey ?? '',
        baseUrl: model.provider?.baseUrl ?? '',
        authFields: (model.provider?.authFields ?? []) as AiModelConfig['provider']['authFields'],
      },
    };
  }
}
