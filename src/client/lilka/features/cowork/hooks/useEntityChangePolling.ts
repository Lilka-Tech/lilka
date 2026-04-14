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
    // The server-side changes router has been removed. Until a new change-feed
    // mechanism lands, fall back to invalidating all known entity queries on a
    // fixed interval so the UI stays roughly up to date.
    const intervalId = setInterval(() => {
      lastCheckedRef.current = Date.now();
      for (const invalidator of Object.values(ENTITY_QUERY_MAP)) {
        try {
          invalidator(utils);
        } catch {
          // Silently ignore invalidation errors
        }
      }
    }, POLLING_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [utils]);
}
