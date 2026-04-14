import { useCallback, useMemo, useState } from 'react';
import { trpc } from '@/client/lilka/service';
import type { ModelOption } from '../../../hooks/useModels';
import { useModels } from '../../../hooks/useModels';
import {
  type AgentSkillRecord,
  type AgentToolPermissionRecord,
  buildGroupSkillIds,
  buildGroupToolPermissions,
  buildSkillGroupsWithState,
  buildToolGroupsWithPermissions,
  buildUpdatedSkillIds,
  buildUpdatedToolPermissions,
  filterSkillGroups,
  filterToolGroups,
  getToolPermissionState,
  type SkillGroupWithState,
  type ToolGroupWithPermissions,
  type ToolPermissionState,
} from './agent-detail.helpers';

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
  filteredToolGroups: ToolGroupWithPermissions[];
  filteredSkillGroups: SkillGroupWithState[];
  getToolState: (toolId: string) => ToolPermissionState;
  handleToolPermissionChange: (toolId: string, state: ToolPermissionState) => void;
  handleAllowAllTools: () => void;
  handleDenyAllTools: () => void;
  handleAllowGroupTools: (groupSlug: string) => void;
  handleDenyGroupTools: (groupSlug: string) => void;
  agentSkills: AgentSkillRecord[];
  handleSkillToggle: (skillId: string, enabled: boolean) => void;
  handleAllowAllSkills: () => void;
  handleDisableAllSkills: () => void;
  handleActivateGroupSkills: (groupId: string | null) => void;
  handleDeactivateGroupSkills: (groupId: string | null) => void;
}

export function useAgentConfig({
  agentId,
  agent,
  updateAgent,
}: UseAgentConfigOptions): AgentConfigState {
  const { models } = useModels();
  const [toolsFilter, setToolsFilter] = useState('');
  const [skillsFilter, setSkillsFilter] = useState('');

  const { data: rawToolGroups } = trpc.toolGroupRouter.queryToolGroups.useQuery();
  const { data: rawSkills } = trpc.skillRouter.querySkills.useQuery();
  const { data: rawSkillGroups } = trpc.skillGroupRouter.querySkillGroups.useQuery();

  const agentToolPermissions = (agent?.toolPermissions || []) as AgentToolPermissionRecord[];
  const agentSkills = (agent?.skills || []) as AgentSkillRecord[];

  const toolGroups = useMemo(
    () => buildToolGroupsWithPermissions((rawToolGroups ?? []) as any[], agentToolPermissions),
    [rawToolGroups, agentToolPermissions],
  );

  const filteredToolGroups = useMemo(
    () => filterToolGroups(toolGroups, toolsFilter),
    [toolGroups, toolsFilter],
  );

  const agentSkillIdSet = useMemo(() => new Set(agentSkills.map((s) => s.id)), [agentSkills]);

  const allSkills = useMemo(
    () => (rawSkills ?? []) as { id: string; name: string; groupId?: string | null }[],
    [rawSkills],
  );

  const skillGroups = useMemo(
    () => buildSkillGroupsWithState((rawSkillGroups ?? []) as any[], allSkills, agentSkillIdSet),
    [rawSkillGroups, allSkills, agentSkillIdSet],
  );

  const filteredSkillGroups = useMemo(
    () => filterSkillGroups(skillGroups, skillsFilter),
    [skillGroups, skillsFilter],
  );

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
    if (!agentId || !agent || !toolGroups.length) return;
    const allPermissions = toolGroups.flatMap((g) =>
      g.tools.map((t) => ({ toolId: t.id, needsApproval: false })),
    );
    updateAgent.mutate({ id: agentId, toolPermissions: allPermissions });
  }, [agent, toolGroups, agentId, updateAgent]);

  const handleDenyAllTools = useCallback(() => {
    if (!agentId || !agent) return;
    updateAgent.mutate({ id: agentId, toolPermissions: [] });
  }, [agent, agentId, updateAgent]);

  const handleAllowGroupTools = useCallback(
    (groupSlug: string) => {
      if (!agentId || !agent) return;
      const group = toolGroups.find((g) => g.slug === groupSlug);
      if (!group) return;
      updateAgent.mutate({
        id: agentId,
        toolPermissions: buildGroupToolPermissions(agentToolPermissions, group.tools, 'allowed'),
      });
    },
    [agent, agentToolPermissions, toolGroups, agentId, updateAgent],
  );

  const handleDenyGroupTools = useCallback(
    (groupSlug: string) => {
      if (!agentId || !agent) return;
      const group = toolGroups.find((g) => g.slug === groupSlug);
      if (!group) return;
      updateAgent.mutate({
        id: agentId,
        toolPermissions: buildGroupToolPermissions(agentToolPermissions, group.tools, 'denied'),
      });
    },
    [agent, agentToolPermissions, toolGroups, agentId, updateAgent],
  );

  const handleActivateGroupSkills = useCallback(
    (groupId: string | null) => {
      if (!agentId || !agent) return;
      const group = skillGroups.find((g) => g.id === groupId);
      if (!group) return;
      const currentIds = agentSkills.map((s) => s.id);
      updateAgent.mutate({
        id: agentId,
        skillIds: buildGroupSkillIds(currentIds, group.skills, 'activate'),
      });
    },
    [agent, agentSkills, skillGroups, agentId, updateAgent],
  );

  const handleDeactivateGroupSkills = useCallback(
    (groupId: string | null) => {
      if (!agentId || !agent) return;
      const group = skillGroups.find((g) => g.id === groupId);
      if (!group) return;
      const currentIds = agentSkills.map((s) => s.id);
      updateAgent.mutate({
        id: agentId,
        skillIds: buildGroupSkillIds(currentIds, group.skills, 'deactivate'),
      });
    },
    [agent, agentSkills, skillGroups, agentId, updateAgent],
  );

  const handleAllowAllSkills = useCallback(() => {
    if (!agentId || !agent || !skillGroups.length) return;
    const allIds = skillGroups.flatMap((g) => g.skills.map((s) => s.id));
    updateAgent.mutate({ id: agentId, skillIds: allIds });
  }, [agent, skillGroups, agentId, updateAgent]);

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
    filteredToolGroups,
    filteredSkillGroups,
    getToolState: (toolId: string) => getToolPermissionState(agentToolPermissions, toolId),
    handleToolPermissionChange,
    handleAllowAllTools,
    handleDenyAllTools,
    handleAllowGroupTools,
    handleDenyGroupTools,
    agentSkills,
    handleSkillToggle,
    handleAllowAllSkills,
    handleDisableAllSkills,
    handleActivateGroupSkills,
    handleDeactivateGroupSkills,
  };
}
