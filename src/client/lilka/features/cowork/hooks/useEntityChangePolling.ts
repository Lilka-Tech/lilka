import { useEffect, useRef } from 'react';
import { trpc } from '@/client/lilka/service';

const POLLING_INTERVAL_MS = 3000;

const ENTITY_QUERY_MAP: Record<string, (utils: ReturnType<typeof trpc.useUtils>) => void> = {
  agent: (utils) => {
    utils.agentRouter.queryAgents.invalidate();
    utils.agentRouter.queryAgentById.invalidate();
  },
  agency: (utils) => {
    utils.agencyRouter.queryAgencies.invalidate();
    utils.agencyRouter.queryAgencyById.invalidate();
  },
  skill: (utils) => {
    utils.skillRouter.querySkills.invalidate();
    utils.skillRouter.querySkillById.invalidate();
    utils.skillGroupRouter.querySkillGroups.invalidate();
  },
  trigger: (utils) => {
    utils.triggerRouter.queryTriggers.invalidate();
    utils.triggerRouter.queryTriggerById.invalidate();
  },
  command: (utils) => {
    utils.commandRouter.queryCommands.invalidate();
    utils.commandRouter.queryCommandById.invalidate();
  },
  task: (utils) => {
    utils.tasksRouter.queryTasks.invalidate();
    utils.tasksRouter.queryTaskById.invalidate();
    utils.tasksRouter.queryTasksByAgency.invalidate();
    utils.tasksRouter.queryTasksByStatus.invalidate();
  },
  step: (utils) => {
    utils.stepRouter.querySteps.invalidate();
    utils.stepRouter.queryStepById.invalidate();
    utils.stepRouter.queryStepsByAgency.invalidate();
  },
  mcp: (utils) => {
    utils.mcpRouter.queryMcps.invalidate();
    utils.mcpRouter.queryMcpById.invalidate();
  },
  filesystem: (utils) => {
    utils.filesystemRouter.listDirectory.invalidate();
    utils.filesystemRouter.getFileStat.invalidate();
    utils.filesystemRouter.searchFiles.invalidate();
  },
};

export function useEntityChangePolling() {
  const utils = trpc.useUtils();
  const lastCheckedRef = useRef(Date.now());

  useEffect(() => {
    const intervalId = setInterval(async () => {
      try {
        const changes = await utils.changesRouter.getEntityChanges.fetch(lastCheckedRef.current);

        const changedTypes = Object.keys(changes);
        if (changedTypes.length > 0) {
          const maxTs = Math.max(...Object.values(changes), lastCheckedRef.current);
          lastCheckedRef.current = maxTs;

          for (const entityType of changedTypes) {
            const invalidator = ENTITY_QUERY_MAP[entityType];
            if (invalidator) {
              invalidator(utils);
            }
          }
        }
      } catch {
        // Silently ignore polling errors — server may be temporarily unavailable
      }
    }, POLLING_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [utils]);
}
