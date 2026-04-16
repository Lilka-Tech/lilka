import { useCallback, useMemo } from 'react';
import { trpc } from '@/client/lilka/service';

export const useAgentHistoryData = () => {
  const utils = trpc.useUtils();

  const handleToolAction = useCallback(
    (result: unknown) => {
      const entity = typeof result === 'object' && result !== null && 'entity' in result ? (result as { entity?: unknown }).entity : undefined;
      if (entity === 'agency') utils.agencyRouter.queryAgencies.invalidate();
      if (entity === 'agent') utils.agentRouter.queryAgents.invalidate();
      if (entity === 'step') utils.stepRouter.queryStepsByAgency.invalidate();
      if (entity === 'command') utils.commandRouter.queryCommands.invalidate();
    },
    [utils],
  );

  const handleToolComplete = useCallback(
    (toolName: string) => {
      const FILESYSTEM_MUTATING_TOOLS = new Set([
        'file_delete',
        'file_move',
        'file_copy',
        'file_rename',
        'file_write',
        'file_create',
        'file_append',
        'file_replace_text',
        'dir_create',
      ]);
      if (FILESYSTEM_MUTATING_TOOLS.has(toolName)) {
        utils.filesystemRouter.listDirectory.invalidate();
      }
    },
    [utils],
  );

  const { data: agents } = trpc.agentRouter.queryAgents.useQuery();

  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => utils.agentRouter.queryAgents.invalidate(),
  });

  return {
    utils,
    agents,
    updateAgent,
    handleToolAction,
    handleToolComplete,
  };
};
