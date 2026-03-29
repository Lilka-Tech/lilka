import { useCallback, useMemo, useState } from 'react';
import { useModels } from '../../../hooks/useModels';
import type { ModelOption } from '../../../hooks/useModels';
import { trpc } from '../../../service';
import {
  buildUpdatedSkillIds,
  buildUpdatedToolPermissions,
  getToolPermissionState,
  sortAndFilterByName,
  type AgentSkillRecord,
  type AgentToolPermissionRecord,
  type ToolPermissionState,
} from './agent-detail.helpers';

interface AgentToolRecord {
  id: string;
  name: string;
}

interface AgentSkillOption {
  id: string;
  name: string;
}

interface AgentModelSummary {
  id: string;
  name?: string;
}

interface AgentConfigData {
  id: string;
  name: string;
  model?: AgentModelSummary | null;
  skills?: AgentSkillRecord[];
  toolPermissions?: AgentToolPermissionRecord[];
  temperature?: number | null;
  maxTokens?: number | null;
}

interface AgentUpdateInput {
  id: string;
  toolPermissions?: { toolId: string; needsApproval: boolean }[];
  skillIds?: string[];
  [key: string]: unknown;
}

interface UseAgentConfigOptions {
  agentId: string | null;
  agent: AgentConfigData | undefined;
  updateAgent: { mutate: (input: AgentUpdateInput) => void };
}

export interface AgentConfigState {
  models: ModelOption[];
  toolsFilter: string;
  setToolsFilter: (value: string) => void;
  skillsFilter: string;
  setSkillsFilter: (value: string) => void;
  filteredTools: AgentToolRecord[];
  filteredSkills: AgentSkillOption[];
  getToolState: (toolId: string) => ToolPermissionState;
  handleToolPermissionChange: (toolId: string, state: ToolPermissionState) => void;
  handleAllowAllTools: () => void;
  handleDenyAllTools: () => void;
  agentSkills: AgentSkillRecord[];
  handleSkillToggle: (skillId: string, enabled: boolean) => void;
  handleAllowAllSkills: () => void;
  handleDisableAllSkills: () => void;
}

export function useAgentConfig({ agentId, agent, updateAgent }: UseAgentConfigOptions): AgentConfigState {
  const { models } = useModels();
  const [toolsFilter, setToolsFilter] = useState('');
  const [skillsFilter, setSkillsFilter] = useState('');

  const { data: rawTools } = trpc.toolRouter.queryTools.useQuery();
  const { data: rawSkills } = trpc.skillRouter.querySkills.useQuery();

  const allTools = useMemo(() => (rawTools ?? []) as AgentToolRecord[], [rawTools]);
  const allSkills = useMemo(() => (rawSkills ?? []) as AgentSkillOption[], [rawSkills]);
  const filteredTools = useMemo(
    () => sortAndFilterByName(allTools, toolsFilter),
    [allTools, toolsFilter],
  );
  const filteredSkills = useMemo(
    () => sortAndFilterByName(allSkills, skillsFilter),
    [allSkills, skillsFilter],
  );

  const agentToolPermissions = (agent?.toolPermissions || []) as AgentToolPermissionRecord[];
  const agentSkills = (agent?.skills || []) as AgentSkillRecord[];

  const handleToolPermissionChange = useCallback(
    (toolId: string, state: ToolPermissionState) => {
      if (!agentId || !agent) return;
      updateAgent.mutate({
        id: agentId,
        toolPermissions: buildUpdatedToolPermissions(agentToolPermissions, toolId, state),
      });
    },
    [agent, agentToolPermissions, agentId, updateAgent],
  );

  const handleSkillToggle = useCallback(
    (skillId: string, enabled: boolean) => {
      if (!agentId || !agent) return;
      updateAgent.mutate({
        id: agentId,
        skillIds: buildUpdatedSkillIds(agentSkills, skillId, enabled),
      });
    },
    [agent, agentSkills, agentId, updateAgent],
  );

  const handleAllowAllTools = useCallback(() => {
    if (!agentId || !agent || !allTools.length) return;
    updateAgent.mutate({
      id: agentId,
      toolPermissions: allTools.map((tool) => ({ toolId: tool.id, needsApproval: false })),
    });
  }, [agent, allTools, agentId, updateAgent]);

  const handleDenyAllTools = useCallback(() => {
    if (!agentId || !agent) return;
    updateAgent.mutate({ id: agentId, toolPermissions: [] });
  }, [agent, agentId, updateAgent]);

  const handleAllowAllSkills = useCallback(() => {
    if (!agentId || !agent || !allSkills.length) return;
    updateAgent.mutate({ id: agentId, skillIds: allSkills.map((skill) => skill.id) });
  }, [agent, allSkills, agentId, updateAgent]);

  const handleDisableAllSkills = useCallback(() => {
    if (!agentId || !agent) return;
    updateAgent.mutate({ id: agentId, skillIds: [] });
  }, [agent, agentId, updateAgent]);

  return {
    models,
    toolsFilter,
    setToolsFilter,
    skillsFilter,
    setSkillsFilter,
    filteredTools,
    filteredSkills,
    getToolState: (toolId: string) => getToolPermissionState(agentToolPermissions, toolId),
    handleToolPermissionChange,
    handleAllowAllTools,
    handleDenyAllTools,
    agentSkills,
    handleSkillToggle,
    handleAllowAllSkills,
    handleDisableAllSkills,
  };
}
