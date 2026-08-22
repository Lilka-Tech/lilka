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
