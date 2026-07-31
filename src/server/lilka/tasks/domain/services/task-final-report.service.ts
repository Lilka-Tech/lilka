import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { generateText } from 'ai';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import { AiPort } from '@/server/shared/modules/ai/ai.port';
import type { AiModelConfig } from '@/server/shared/types/ai-provider.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { TaskEntity } from '../entities/task.entity';

const FINAL_REPORT_SYSTEM_PROMPT = `You write concise final execution reports for Lilka coding tasks that ran in an isolated git worktree.

Return Markdown only. Structure:
- ## Resumo
- ## Alterações no repositório
- ## Resultado da execução
- ## Próximos passos (if applicable)

Be factual, use Portuguese, and do not invent changes that are not supported by the provided context.`;

export type WorktreeFinalReportInfo = {
  path: string;
  branch: string;
  repoPath: string;
  baseBranch: string;
};

export type WorktreeFinalReportGitState = {
  headSha: string;
  committed: boolean;
};

export type GenerateFinalReportInput = {
  task: TaskEntity;
  worktreeInfo: WorktreeFinalReportInfo;
  terminalStatus: TaskStatus;
  gitState: WorktreeFinalReportGitState;
  executionOutput?: string;
};

export function buildTaskFinalReportFallback(input: GenerateFinalReportInput): string {
  const { task, worktreeInfo, terminalStatus, gitState, executionOutput } = input;
  const completionAction = task.worktreeCompletionAction ?? 'none';
  const steps = (task.stepExecutions ?? [])
    .filter((record) => record.status === 'completed' || record.status === 'failed')
    .map((record) => `- **${record.stepName}** (${record.status})`)
    .join('\n');

  return [
    '# Relatório final da task',
    '',
    '## Resumo',
    `- Task \`${task.id}\` finalizou com status **${terminalStatus}**.`,
    `- Branch de trabalho: \`${worktreeInfo.branch}\` (base: \`${worktreeInfo.baseBranch}\`).`,
    `- HEAD persistido: \`${gitState.headSha}\`${gitState.committed ? ' (commit criado para mudanças pendentes)' : ' (sem mudanças pendentes)'}.`,
    `- Ação pós-execução configurada: \`${completionAction}\`.`,
    '',
    '## Alterações no repositório',
    `- Repositório: \`${worktreeInfo.repoPath}\``,
    `- Worktree usado: \`${worktreeInfo.path}\``,
    '',
    '## Resultado da execução',
    executionOutput?.trim() || '(sem saída registrada)',
    '',
    '## Passos executados',
    steps || '(nenhum passo registrado)',
    '',
    '## Próximos passos',
    completionAction === 'merge_local'
      ? 'As alterações foram mescladas localmente na branch base.'
      : completionAction === 'open_pr'
        ? 'Abra ou revise o Pull Request a partir da branch de trabalho, se ainda não foi criado automaticamente.'
        : `As alterações permanecem na branch \`${worktreeInfo.branch}\`; o worktree local foi removido ao final da execução.`,
  ].join('\n');
}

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
      `Commit de persistência criado: ${input.gitState.committed ? 'sim' : 'não'}`,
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
