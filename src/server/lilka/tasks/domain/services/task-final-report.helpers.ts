import { TaskStatus } from '@/server/shared/enums/workflows/task-status.enum';
import type { TaskEntity } from '../entities/task.entity';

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
    `- Estado Git: \`${gitState.headSha}\`${gitState.committed ? ' (conteúdo alterado)' : ' (sem mudanças pendentes)'}.`,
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
    `As alterações permanecem no checkout/worktree \`${worktreeInfo.path}\`. Concluir a task não integra, remove ou modifica esse workspace.`,
  ].join('\n');
}
