import type { CSSProperties } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { AgentCapabilityModePicker, resolveAgentCapabilityMode } from '@/client/lilka/components/molecules/AgentCapabilityModePicker';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isAcpAgent } from '@/client/lilka/utils/agentPresentation';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';
import type { CapabilityCatalogResponse } from '@/server/lilka/tools/inbound/dtos/capability-catalog.dto';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

export interface SkillsTabProps {
  agent: AgentResponse;
  onOpenSkills?: () => void;
}

export type ToolItem = {
  id: string;
  key: string;
  name: string;
  ref?: string;
  runtimeName?: string;
  packRef?: string;
  description: string;
  selectable: boolean;
  selected: boolean;
  automatic: boolean;
  effective: boolean;
  availability: CapabilityCatalogResponse[number]['availability'];
  reason: string;
  origin: CapabilityCatalogResponse[number]['origin'];
  owner: CapabilityCatalogResponse[number]['owner'];
  scopes: CapabilityCatalogResponse[number]['scopes'];
  protocolEffect?: CapabilityCatalogResponse[number]['protocolEffect'];
  revision?: CapabilityCatalogResponse[number]['revision'];
  groupId?: string | null;
  group?: { id: string; name: string; slug: string; icon: string | null } | null;
  permissionKind?: 'tool' | 'skill' | 'mcp' | 'advisor';
};

type AgentToolPermission = { kind: ToolCallPermissionKind.TOOL; toolId: string };
type AgentMcpPermission = { kind: ToolCallPermissionKind.MCP; mcpId: string };
type AgentSkillPermission = { kind: ToolCallPermissionKind.SKILL; skillId: string };
type AgentAdvisorPermission = { kind: ToolCallPermissionKind.ADVISOR; advisorAgentId: string };
type AnyAgentPermission = AgentToolPermission | AgentMcpPermission | AgentSkillPermission | AgentAdvisorPermission;

type McpItemData = {
  id: string;
  name: string;
  transport: 'stdio' | 'streamable-http' | 'sse';
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
  originCapabilityId?: string | null;
};

function mcpTransportLabel(transport: McpItemData['transport']): 'stdio' | 'streamable-http' {
  return transport === 'sse' ? 'streamable-http' : transport;
}

type Section<T> = {
  id: string;
  title: string;
  items: T[];
};

function collectPermissionIds(permissions: AnyAgentPermission[], kind: ToolCallPermissionKind): Set<string> {
  return new Set(
    permissions
      .filter((permission) => permission.kind === kind)
      .map((permission) => {
        if (kind === ToolCallPermissionKind.TOOL) return (permission as AgentToolPermission).toolId;
        if (kind === ToolCallPermissionKind.MCP) return (permission as AgentMcpPermission).mcpId;
        if (kind === ToolCallPermissionKind.SKILL) return (permission as AgentSkillPermission).skillId;
        if (kind === ToolCallPermissionKind.ADVISOR) return (permission as AgentAdvisorPermission).advisorAgentId;
        return '';
      })
      .filter(Boolean),
  );
}

function buildPermissions(toolIds: Set<string>, mcpIds: Set<string>, skillIds: Set<string>, advisorAgentIds: Set<string>) {
  return [
    ...[...toolIds].map((toolId) => ({ kind: ToolCallPermissionKind.TOOL, toolId })),
    ...[...mcpIds].map((mcpId) => ({ kind: ToolCallPermissionKind.MCP, mcpId })),
    ...[...skillIds].map((skillId) => ({ kind: ToolCallPermissionKind.SKILL, skillId })),
    ...[...advisorAgentIds].map((advisorAgentId) => ({ kind: ToolCallPermissionKind.ADVISOR, advisorAgentId })),
  ];
}

const rootStyle: CSSProperties = {
  padding: '20px clamp(16px, 4vw, 28px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
  minWidth: 0,
  maxWidth: 820,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const tabSectionsCss = `
.lk-agent-tab-sections > * {
  flex-shrink: 0;
  min-width: 0;
}
`;

const textWrapStyle: CSSProperties = {
  minWidth: 0,
  overflowWrap: 'anywhere',
  wordBreak: 'break-word',
};

const cardContentStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  minWidth: 0,
};

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 2px 2px',
  minWidth: 0,
};

const sectionHeaderButtonStyle: CSSProperties = {
  ...sectionHeaderStyle,
  minHeight: 40,
  width: '100%',
  border: 0,
  background: 'transparent',
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  padding: 12,
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
  minWidth: 0,
  overflow: 'hidden',
  color: 'var(--lk-fg)',
};

const searchRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
  gap: 8,
  alignItems: 'end',
  minWidth: 0,
};

const searchLabelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  minWidth: 0,
};

const searchLabelTextStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-2)',
};

const skillsTabCss = `
.lk-agent-capability-secondary {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

@media (max-width: 560px) {
  .lk-agent-capability-search {
    grid-template-columns: minmax(0, 1fr);
  }

  .lk-agent-capability-search button {
    width: 100%;
    justify-content: center;
  }
}
`;

export function SkillsTab({ agent, onOpenSkills }: SkillsTabProps) {
  const acpAgent = isAcpAgent(agent);
  const utils = trpc.useUtils();
  const [showInvalid, setShowInvalid] = useState(false);
  const [skillSearch, setSkillSearch] = useState('');
  const [toolSearch, setToolSearch] = useState('');
  const [mcpSearch, setMcpSearch] = useState('');
  const [collapsedToolGroupIds, setCollapsedToolGroupIds] = useState<Set<string>>(() => new Set());
  const initializedToolGroupsRef = useRef(false);

  const permissions = useMemo(() => (agent.toolCallPermissions ?? []) as AnyAgentPermission[], [agent.toolCallPermissions]);

  const [selectedSkillIdsDraft, setSelectedSkillIdsDraft] = useState<Set<string>>(() => collectPermissionIds(permissions, ToolCallPermissionKind.SKILL));
  const [selectedToolIdsDraft, setSelectedToolIdsDraft] = useState<Set<string>>(() => collectPermissionIds(permissions, ToolCallPermissionKind.TOOL));
  const [selectedMcpIdsDraft, setSelectedMcpIdsDraft] = useState<Set<string>>(() => collectPermissionIds(permissions, ToolCallPermissionKind.MCP));
  const [selectedAdvisorIdsDraft, setSelectedAdvisorIdsDraft] = useState<Set<string>>(() => collectPermissionIds(permissions, ToolCallPermissionKind.ADVISOR));

  const syncedAgentIdRef = useRef(agent.id);

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({ includeInvalid: showInvalid });
  const skillGroupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const capabilityCatalogInput = { agentId: agent.id, ...(agent.scopeProjectId ? { projectId: agent.scopeProjectId } : {}) };
  const capabilityCatalogQuery = trpc.toolRouter.queryCapabilityCatalog.useQuery(capabilityCatalogInput);
  const mcpsQuery = trpc.mcpRouter.queryMcps.useQuery();
  const pluginsQuery = trpc.pluginRouter.listPlugins.useQuery();
  const pluginBindingsQuery = trpc.pluginRouter.listAgentPluginBindings.useQuery({ agentId: agent.id });
  const pluginComponentsByProjection = useMemo(
    () =>
      new Map(
        (pluginsQuery.data ?? []).flatMap((plugin) =>
          plugin.components.flatMap((component) => (component.projectionId ? [[component.projectionId, { plugin, component }] as const] : [])),
        ),
      ),
    [pluginsQuery.data],
  );
  const bindPlugin = trpc.pluginRouter.bindPluginComponent.useMutation({
    onSuccess: () => {
      void utils.agentRouter.queryAgentById.invalidate({ id: agent.id });
      void utils.pluginRouter.listPlugins.invalidate();
      void utils.pluginRouter.listAgentPluginBindings.invalidate({ agentId: agent.id });
    },
  });
  const unbindPlugin = trpc.pluginRouter.unbindPluginComponent.useMutation({
    onSuccess: () => {
      void utils.agentRouter.queryAgentById.invalidate({ id: agent.id });
      void utils.pluginRouter.listPlugins.invalidate();
      void utils.pluginRouter.listAgentPluginBindings.invalidate({ agentId: agent.id });
    },
  });
  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: (updated) => {
      if (updated.scopeProjectId) {
        utils.agentRouter.queryAgentsByProject.setData({ projectId: updated.scopeProjectId }, (agents) =>
          agents?.map((item) => (item.id === updated.id ? updated : item)),
        );
      }
      void utils.agentRouter.queryAgents.invalidate();
      void utils.agentRouter.queryAgentById.invalidate({ id: agent.id });
      void utils.toolRouter.queryCapabilityCatalog.invalidate(capabilityCatalogInput);
    },
  });

  const selectedSkillIdsFromAgent = useMemo(() => collectPermissionIds(permissions, ToolCallPermissionKind.SKILL), [permissions]);
  const selectedToolIdsFromAgent = useMemo(() => collectPermissionIds(permissions, ToolCallPermissionKind.TOOL), [permissions]);
  const selectedMcpIdsFromAgent = useMemo(() => collectPermissionIds(permissions, ToolCallPermissionKind.MCP), [permissions]);
  const selectedAdvisorIdsFromAgent = useMemo(() => collectPermissionIds(permissions, ToolCallPermissionKind.ADVISOR), [permissions]);

  const selectedSkillIds = selectedSkillIdsDraft;
  const selectedToolIds = selectedToolIdsDraft;
  const selectedMcpIds = selectedMcpIdsDraft;
  const selectedAdvisorIds = selectedAdvisorIdsDraft;
  // Tool sections render both tool-kind and advisor-kind items; the toggles route by id kind.
  const selectedToolSectionIds = useMemo(() => new Set([...selectedToolIds, ...selectedAdvisorIds]), [selectedToolIds, selectedAdvisorIds]);

  const mcpList = (mcpsQuery.data ?? []) as McpItemData[];
  const catalogTools = useMemo(
    () =>
      ((capabilityCatalogQuery.data ?? []) as CapabilityCatalogResponse).map((item) => ({
        ...item,
        // Tool/advisor items carry their own permission id; others fall back to the catalog key.
        id: item.permission?.kind === 'tool' || item.permission?.kind === 'advisor' ? item.permission.id : item.key,
        permissionKind: item.permission?.kind,
        groupId: item.group.key,
        group: { id: item.group.key, name: item.group.name, slug: item.group.key, icon: item.group.icon ?? null },
      })),
    [capabilityCatalogQuery.data],
  );
  const catalogToolIds = useMemo(
    () => new Set(catalogTools.filter((tool) => tool.selectable && tool.permissionKind !== 'advisor').map((tool) => tool.id)),
    [catalogTools],
  );
  // Advisor items are governed by advisor-kind permissions keyed by advisorAgentId.
  const advisorCatalogIds = useMemo(
    () => new Set(catalogTools.filter((tool) => tool.permissionKind === 'advisor').map((tool) => tool.id)),
    [catalogTools],
  );
  const selectedCatalogToolCount = useMemo(() => [...selectedToolIds].filter((toolId) => catalogToolIds.has(toolId)).length, [catalogToolIds, selectedToolIds]);

  const skillSections = useMemo(
    () => groupSkills(skillsQuery.data ?? [], skillGroupsQuery.data ?? [], skillSearch),
    [skillGroupsQuery.data, skillSearch, skillsQuery.data],
  );

  const toolSections = useMemo(() => groupTools(catalogTools, toolSearch), [catalogTools, toolSearch]);

  const mcps = useMemo(() => filterMcps(mcpList, mcpSearch), [mcpList, mcpSearch]);
  const skillsCatalogError = skillsQuery.isError || skillGroupsQuery.isError;
  const toolsCatalogError = capabilityCatalogQuery.isError;
  const isSavingCapability = updateAgent.isPending || bindPlugin.isPending || unbindPlugin.isPending;

  const automaticCapabilityCount = catalogTools.filter((tool) => tool.automatic).length;
  const effectiveCapabilityCount = catalogTools.filter((tool) => tool.effective).length;
  const dynamicCapabilityCount = catalogTools.filter((tool) => tool.availability === 'dynamic' || tool.availability === 'error').length;

  const toolExecutionMode = (agent.toolExecutionMode as ToolExecutionMode | null | undefined) ?? ToolExecutionMode.SYNC;

  const resetCapabilityDrafts = () => {
    setSelectedSkillIdsDraft(selectedSkillIdsFromAgent);
    setSelectedToolIdsDraft(selectedToolIdsFromAgent);
    setSelectedMcpIdsDraft(selectedMcpIdsFromAgent);
    setSelectedAdvisorIdsDraft(selectedAdvisorIdsFromAgent);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: refetches for the same agent must not overwrite local permission drafts.
  useEffect(() => {
    if (syncedAgentIdRef.current === agent.id) return;
    syncedAgentIdRef.current = agent.id;
    resetCapabilityDrafts();
  }, [agent.id]);

  useEffect(() => {
    if (initializedToolGroupsRef.current || capabilityCatalogQuery.isLoading || toolSections.length === 0) return;
    initializedToolGroupsRef.current = true;
    setCollapsedToolGroupIds(new Set(toolSections.map((section) => section.id)));
  }, [toolSections, capabilityCatalogQuery.isLoading]);

  const toggleSkill = (skillId: string, checked: boolean) => {
    const next = new Set(selectedSkillIds);
    if (checked) next.add(skillId);
    else next.delete(skillId);
    setSelectedSkillIdsDraft(next);
    const projected = pluginComponentsByProjection.get(skillId);
    if (projected) {
      if (!projected.component.id) return resetCapabilityDrafts();
      const mutation = checked ? bindPlugin : unbindPlugin;
      mutation.mutate({ componentId: projected.component.id, agentId: agent.id }, { onError: resetCapabilityDrafts });
      return;
    }
    updateAgent.mutate(
      { id: agent.id, toolCallPermissions: buildPermissions(selectedToolIds, selectedMcpIds, next, selectedAdvisorIds) },
      { onError: resetCapabilityDrafts },
    );
  };

  const toggleTool = (toolId: string, checked: boolean) => {
    // Advisor items are governed by a separate advisor-kind permission keyed by advisorAgentId.
    if (advisorCatalogIds.has(toolId)) {
      const nextAdvisors = new Set(selectedAdvisorIds);
      if (checked) nextAdvisors.add(toolId);
      else nextAdvisors.delete(toolId);
      setSelectedAdvisorIdsDraft(nextAdvisors);
      updateAgent.mutate(
        { id: agent.id, toolCallPermissions: buildPermissions(selectedToolIds, selectedMcpIds, selectedSkillIds, nextAdvisors) },
        { onError: resetCapabilityDrafts },
      );
      return;
    }
    const next = new Set(selectedToolIds);
    if (checked) next.add(toolId);
    else next.delete(toolId);
    setSelectedToolIdsDraft(next);
    updateAgent.mutate(
      { id: agent.id, toolCallPermissions: buildPermissions(next, selectedMcpIds, selectedSkillIds, selectedAdvisorIds) },
      { onError: resetCapabilityDrafts },
    );
  };

  const toggleToolGroupPermission = (toolIds: string[], checked: boolean) => {
    // A group may be advisor-only (the "Advisor" group) or tool-only; route by membership.
    const advisorTargets = toolIds.filter((id) => advisorCatalogIds.has(id));
    const toolTargets = toolIds.filter((id) => !advisorCatalogIds.has(id));
    const nextTools = new Set(selectedToolIds);
    for (const toolId of toolTargets) {
      if (checked) nextTools.add(toolId);
      else nextTools.delete(toolId);
    }
    const nextAdvisors = new Set(selectedAdvisorIds);
    for (const advisorId of advisorTargets) {
      if (checked) nextAdvisors.add(advisorId);
      else nextAdvisors.delete(advisorId);
    }
    setSelectedToolIdsDraft(nextTools);
    setSelectedAdvisorIdsDraft(nextAdvisors);
    updateAgent.mutate(
      { id: agent.id, toolCallPermissions: buildPermissions(nextTools, selectedMcpIds, selectedSkillIds, nextAdvisors) },
      { onError: resetCapabilityDrafts },
    );
  };

  const toggleMcp = (mcpId: string, checked: boolean) => {
    const next = new Set(selectedMcpIds);
    if (checked) next.add(mcpId);
    else next.delete(mcpId);
    setSelectedMcpIdsDraft(next);
    const projected = pluginComponentsByProjection.get(mcpId);
    if (projected) {
      if (!projected.component.id) return resetCapabilityDrafts();
      const mutation = checked ? bindPlugin : unbindPlugin;
      mutation.mutate({ componentId: projected.component.id, agentId: agent.id }, { onError: resetCapabilityDrafts });
      return;
    }
    updateAgent.mutate(
      { id: agent.id, toolCallPermissions: buildPermissions(selectedToolIds, next, selectedSkillIds, selectedAdvisorIds) },
      { onError: resetCapabilityDrafts },
    );
  };

  const toggleToolGroup = (groupId: string) => {
    setCollapsedToolGroupIds((current) => {
      const next = new Set(current);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const updateCapabilityMode = (field: 'toolUseMode' | 'skillUseMode' | 'mcpUseMode', value: AgentCapabilityMode) => {
    updateAgent.mutate({ id: agent.id, [field]: value });
  };

  const toolUseMode = resolveAgentCapabilityMode(agent.toolUseMode as string | null | undefined);
  const skillUseMode = resolveAgentCapabilityMode(agent.skillUseMode as string | null | undefined);
  const mcpUseMode = resolveAgentCapabilityMode(agent.mcpUseMode as string | null | undefined);

  return (
    <div className="lk-agent-tab-sections" style={rootStyle}>
      <style>{skillsTabCss}</style>
      <style>{tabSectionsCss}</style>

      {isSavingCapability ? <InlineStatus compact>{uiText('console.saving.this.agent.s.permissions.and.modes.101e68')}</InlineStatus> : null}
      {updateAgent.isError ? (
        <InlineStatus tone="error" compact>
          {uiText('console.could.not.save.the.agent.s.capabilities.fb54e5')}{' '}
          {updateAgent.error?.message ?? uiText('console.check.the.local.service.and.try.again.d142f5')}
        </InlineStatus>
      ) : null}

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
          padding: '12px 14px',
          border: '1px solid var(--lk-border)',
          borderRadius: 8,
          background: 'var(--lk-bg-2)',
        }}
      >
        <Icon name="Tool" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--lk-fg)' }}>{uiText('console.agent.capabilities.c1047f')}</span>
        <Chip className="lk-mono">
          {selectedCatalogToolCount} {uiText('components.selected.d5d222')}
        </Chip>
        <Chip className="lk-mono">
          {automaticCapabilityCount} {uiText('console.automatic.339a10')}
        </Chip>
        <Chip className="lk-mono">
          {effectiveCapabilityCount} {uiText('components.effective.ee2379')}
        </Chip>
        {dynamicCapabilityCount ? (
          <Chip className="lk-mono">
            {dynamicCapabilityCount} {uiText('console.dynamic.error.67c55d')}
          </Chip>
        ) : null}
        <Chip className="lk-mono">{selectedMcpIds.size} MCPs</Chip>
        <Chip className="lk-mono">{selectedSkillIds.size} skills</Chip>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--lk-fg-3)' }}>{uiText('components.expand.the.category.you.want.to.review.cfbb1b')}</span>
      </div>

      <CollapsibleCard
        defaultExpanded={false}
        title={uiText('console.execution.modes.0c20ce')}
        subtitle={
          acpAgent
            ? uiText('console.how.permitted.skills.and.mcps.reach.the.llm.native.1fec70')
            : uiText('console.how.permitted.tools.skills.and.mcps.reach.the.llm.344884')
        }
      >
        <div style={{ ...cardContentStyle, gap: 16 }}>
          {acpAgent ? null : (
            <ToolExecutionModePicker
              value={toolExecutionMode}
              disabled={updateAgent.isPending}
              onChange={(value) => updateAgent.mutate({ id: agent.id, toolExecutionMode: value })}
            />
          )}
          {acpAgent ? null : toolExecutionMode === ToolExecutionMode.ASYNC ? (
            <InlineStatus compact>
              {uiText('console.in.asynchronous.mode.the.tools.a094fc')} <code>check_process</code> e <code>await_process</code>{' '}
              {uiText('console.are.automatically.added.to.the.agent.s.tool.set.2b5c82')}
            </InlineStatus>
          ) : null}
          {acpAgent ? null : (
            <AgentCapabilityModePicker
              label={uiText('console.tool.mode.701290')}
              description={uiText('console.controls.native.operational.tool.calls.filesystem.git.workspace.etc.f59432')}
              value={toolUseMode}
              disabled={updateAgent.isPending}
              onChange={(value) => updateCapabilityMode('toolUseMode', value)}
            />
          )}
          {acpAgent ? (
            <>
              <InlineStatus compact>
                {uiText('console.acp.agents.receive.mcps.through.cffcac')} <code>session/new</code> {uiText('components.of.the.protocol.including.0afa01')}{' '}
                <code>lilka-workspace</code> {uiText('console.when.permitted.the.mcp.mode.selector.below.applies.only.0a7b6d')}
              </InlineStatus>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>{uiText('console.acp.tool.strategy.cf8363')}</span>
                <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                  {uiText('console.controls.whether.the.agent.uses.native.acp.protocol.capabilities.c13b4e')} <code>lilka-workspace</code>{' '}
                  {uiText('components.via.mcp.or.both.40bad5')}
                </span>
                <select
                  value={typeof agent.acpOptions?.acpToolStrategy === 'string' ? agent.acpOptions.acpToolStrategy : 'hybrid'}
                  disabled={updateAgent.isPending}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value !== 'native' && value !== 'mcp' && value !== 'hybrid') return;
                    updateAgent.mutate({
                      id: agent.id,
                      acpOptions: { ...(agent.acpOptions ?? {}), acpToolStrategy: value },
                    });
                  }}
                  style={{ ...inputStyle, maxWidth: 280 }}
                >
                  <option value="hybrid">{uiText('console.hybrid.native.lilka.workspace.992daf')}</option>
                  <option value="native">{uiText('components.native.acp.protocol.only.b18185')}</option>
                  <option value="mcp">{uiText('components.mcp.lilka.workspace.only.b119a4')}</option>
                </select>
              </label>
            </>
          ) : (
            <AgentCapabilityModePicker
              label={uiText('components.mcp.mode.53c1b5')}
              description={uiText('console.controls.how.tools.from.attached.mcp.servers.reach.the.87dd59')}
              value={mcpUseMode}
              disabled={updateAgent.isPending}
              onChange={(value) => updateCapabilityMode('mcpUseMode', value)}
            />
          )}
          <AgentCapabilityModePicker
            label={uiText('components.skills.mode.77b1b1')}
            description={uiText('console.controls.how.the.agent.discovers.and.executes.catalog.skills.c9f8c0')}
            value={skillUseMode}
            disabled={updateAgent.isPending}
            onChange={(value) => updateCapabilityMode('skillUseMode', value)}
          />
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        defaultExpanded
        title="Plugins"
        subtitle={uiText('console.native.codex.claude.skills.and.mcps.explicitly.enabled.for.eda9ef')}
        right={
          <Chip className="lk-mono">
            {pluginBindingsQuery.data?.filter((binding) => binding.active).length ?? 0} {uiText('components.active.7ee580')}
          </Chip>
        }
      >
        <div style={cardContentStyle}>
          {pluginsQuery.isLoading || pluginBindingsQuery.isLoading ? (
            <InlineStatus compact>{uiText('console.loading.plugins.and.bindings.20a26c')}</InlineStatus>
          ) : null}
          {pluginsQuery.data?.map((plugin) => {
            const components = plugin.components.filter((component) => component.kind === 'skill' || component.kind === 'mcp');
            const missingSecrets = plugin.secrets.filter((secret) => !secret.configured).map((secret) => secret.name);
            const ready = plugin.status === 'active' && plugin.trusted && missingSecrets.length === 0;
            return (
              <section key={plugin.id} style={{ ...itemStyle, alignItems: 'stretch', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 13 }}>{plugin.name}</strong>
                  <Chip className="lk-mono">{plugin.format}</Chip>
                  <Chip className="lk-mono">v{plugin.version}</Chip>
                  <Chip className="lk-mono">{plugin.scope}</Chip>
                  <span style={{ fontSize: 11, color: ready ? 'var(--lk-ok)' : 'var(--lk-fg-3)' }}>
                    {ready ? uiText('console.trusted.and.active.773469') : plugin.status}
                  </span>
                </div>
                <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                  {plugin.namespace} · {plugin.digest.slice(0, 12)}
                </div>
                {missingSecrets.length ? (
                  <InlineStatus compact tone="warning">
                    {uiText('components.pending.secrets.in.console.1c1377')} {missingSecrets.join(', ')}
                  </InlineStatus>
                ) : null}
                {components.map((component) => {
                  const binding = pluginBindingsQuery.data?.find((item) => item.componentId === component.id);
                  const selectable = ready && component.compatibility === 'supported' && Boolean(component.projectionId);
                  return (
                    <div
                      key={component.id ?? component.ref}
                      style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 8, borderTop: '1px solid var(--lk-border)' }}
                    >
                      <Toggle
                        on={binding?.active ?? false}
                        disabled={!selectable || isSavingCapability}
                        onChange={(checked) => {
                          if (!component.id) return;
                          (checked ? bindPlugin : unbindPlugin).mutate({ componentId: component.id, agentId: agent.id });
                        }}
                        ariaLabel={`${binding?.active ? uiText('console.disable.79db9f') : uiText('console.enable.dbb3d0')} ${component.namespace}`}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <code>{component.namespace}</code>
                          <Chip className="lk-mono">{component.kind}</Chip>
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{component.description || component.ref}</div>
                        {binding?.degradedReason ? <div style={{ fontSize: 11, color: 'var(--lk-warn)' }}>{binding.degradedReason}</div> : null}
                      </div>
                    </div>
                  );
                })}
                {!components.length ? <InlineStatus compact>{uiText('console.this.plugin.has.no.executable.skills.or.mcps.in.753bdb')}</InlineStatus> : null}
              </section>
            );
          })}
          {pluginBindingsQuery.data
            ?.filter((binding) => !binding.active && binding.degradedReason && !pluginsQuery.data?.some((plugin) => plugin.id === binding.pluginId))
            .map((binding) => (
              <InlineStatus key={binding.id} compact tone="warning">
                {binding.pluginName} / {binding.componentNamespace}: {binding.degradedReason}
              </InlineStatus>
            ))}
          {!pluginsQuery.isLoading && !pluginsQuery.data?.length ? (
            <EmptyState
              icon="Box"
              title={uiText('console.no.plugins.installed.063535')}
              description={uiText('console.import.and.approve.a.plugin.in.console.to.make.af7431')}
              density="inline"
            />
          ) : null}
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        defaultExpanded={false}
        title="Skills"
        subtitle={uiText('console.behavior.packages.linked.to.this.agent.e6a32b')}
        right={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Chip className="lk-mono">{selectedSkillIds.size}</Chip>
            <Toggle
              on={showInvalid}
              onChange={setShowInvalid}
              label={uiText('console.invalid.89a34a')}
              ariaLabel={uiText('console.show.invalid.skills.0b091f')}
            />
            {onOpenSkills ? (
              <Button size="sm" leftIcon={<Icon name="Sparkles" size="sm" />} onClick={onOpenSkills}>
                {uiText('console.catalog.d92b81')}
              </Button>
            ) : null}
          </div>
        }
      >
        <div style={cardContentStyle}>
          <CatalogSearch
            label={uiText('console.search.skills.17046b')}
            value={skillSearch}
            onChange={setSkillSearch}
            placeholder={uiText('console.name.description.or.group.61cb92')}
            onClear={() => setSkillSearch('')}
          />
          {skillsQuery.isLoading || skillGroupsQuery.isLoading ? (
            <InlineStatus compact>{uiText('console.loading.skills.and.groups.from.the.local.catalog.5c51c5')}</InlineStatus>
          ) : null}
          {skillsCatalogError ? (
            <EmptyState
              icon="Flag"
              title={uiText('console.could.not.load.skills.34f35c')}
              description={uiText('console.check.the.local.skills.catalog.and.its.groups.then.b0d668')}
              tone="error"
              density="inline"
              role="alert"
            />
          ) : null}
          {skillSections.map((section) => (
            <SkillSection key={section.id} section={section} selected={selectedSkillIds} disabled={updateAgent.isPending} onToggle={toggleSkill} />
          ))}
          {!skillsQuery.isLoading && !skillsCatalogError && skillSections.length === 0 ? (
            <EmptyState
              icon="Sparkles"
              title={skillSearch.trim() ? uiText('console.no.skills.match.your.search.e25db0') : uiText('console.no.skills.available.b6127d')}
              description={
                skillSearch.trim()
                  ? uiText('console.search.by.name.description.or.group.4853c3')
                  : uiText('console.valid.skills.in.the.local.catalog.can.be.linked.cc49b4')
              }
              density="inline"
              actions={skillSearch.trim() ? [{ label: uiText('console.clear.search.7a08af'), onClick: () => setSkillSearch('') }] : undefined}
            />
          ) : null}
        </div>
      </CollapsibleCard>

      {acpAgent ? null : (
        <CollapsibleCard
          defaultExpanded={false}
          title={uiText('console.tools.1edaef')}
          subtitle={uiText('console.native.calls.enabled.for.this.agent.518990')}
          right={<Chip className="lk-mono">{selectedCatalogToolCount}</Chip>}
        >
          <div style={cardContentStyle}>
            <CatalogSearch
              label={uiText('console.search.tools.24757a')}
              value={toolSearch}
              onChange={setToolSearch}
              placeholder={uiText('console.name.reference.runtime.name.or.group.a57502')}
              onClear={() => setToolSearch('')}
            />
            {capabilityCatalogQuery.isLoading ? (
              <InlineStatus compact>{uiText('console.loading.tools.and.groups.available.to.agents.17968e')}</InlineStatus>
            ) : null}
            {toolsCatalogError ? (
              <EmptyState
                icon="Flag"
                title={uiText('console.could.not.load.tools.c4e9e3')}
                description={uiText('console.check.the.local.tool.catalog.and.its.groups.then.a440df')}
                tone="error"
                density="inline"
                role="alert"
              />
            ) : null}
            {toolSections.map((section) => (
              <ToolSection
                key={section.id}
                section={section}
                selected={selectedToolSectionIds}
                disabled={updateAgent.isPending}
                collapsed={collapsedToolGroupIds.has(section.id)}
                onGroupToggle={() => toggleToolGroup(section.id)}
                onGroupPermissionToggle={toggleToolGroupPermission}
                onToggle={toggleTool}
              />
            ))}
            {!capabilityCatalogQuery.isLoading && !toolsCatalogError && toolSections.length === 0 ? (
              <EmptyState
                icon="Tool"
                title={toolSearch.trim() ? uiText('console.no.tools.match.your.search.7d0c31') : uiText('console.no.tools.available.b22380')}
                description={
                  toolSearch.trim()
                    ? uiText('console.search.by.name.description.group.or.slug.8e83b1')
                    : uiText('console.registered.native.tools.can.be.enabled.for.this.agent.1f0085')
                }
                density="inline"
                actions={toolSearch.trim() ? [{ label: uiText('console.clear.search.7a08af'), onClick: () => setToolSearch('') }] : undefined}
              />
            ) : null}
          </div>
        </CollapsibleCard>
      )}

      {acpAgent ? (
        <CollapsibleCard
          defaultExpanded={false}
          title={uiText('console.acp.tools.b07d40')}
          subtitle={uiText('console.permissions.provided.by.the.selected.acp.strategy.07313e')}
        >
          <div style={cardContentStyle}>
            <InlineStatus compact>
              {uiText('components.in.native.mode.e407fc')} <code>file_read</code> {uiText('components.authorizes.reading.640cc3')} <code>file_write</code>{' '}
              {uiText('components.authorizes.writing.and.e41eb7')} <code>run_shell</code>{' '}
              {uiText('console.authorizes.terminal.access.in.mcp.mode.the.selected.tools.9c9381')}
            </InlineStatus>
            <CatalogSearch
              label={uiText('console.search.tools.24757a')}
              value={toolSearch}
              onChange={setToolSearch}
              placeholder={uiText('console.name.reference.runtime.name.or.group.a57502')}
              onClear={() => setToolSearch('')}
            />
            {capabilityCatalogQuery.isLoading ? (
              <InlineStatus compact>{uiText('console.loading.tools.and.groups.available.to.agents.17968e')}</InlineStatus>
            ) : null}
            {toolsCatalogError ? (
              <EmptyState
                icon="Flag"
                title={uiText('console.could.not.load.tools.c4e9e3')}
                description={uiText('console.check.the.local.tool.catalog.and.its.groups.then.a440df')}
                tone="error"
                density="inline"
                role="alert"
              />
            ) : null}
            {toolSections.map((section) => (
              <ToolSection
                key={section.id}
                section={section}
                selected={selectedToolSectionIds}
                disabled={updateAgent.isPending}
                collapsed={collapsedToolGroupIds.has(section.id)}
                onGroupToggle={() => toggleToolGroup(section.id)}
                onGroupPermissionToggle={toggleToolGroupPermission}
                onToggle={toggleTool}
              />
            ))}
            {!capabilityCatalogQuery.isLoading && !toolsCatalogError && toolSections.length === 0 ? (
              <EmptyState
                icon="Tool"
                title={toolSearch.trim() ? uiText('console.no.tools.match.your.search.7d0c31') : uiText('console.no.tools.available.b22380')}
                description={
                  toolSearch.trim()
                    ? uiText('console.search.by.name.description.group.or.slug.8e83b1')
                    : uiText('console.registered.native.tools.can.be.enabled.for.this.agent.1f0085')
                }
                density="inline"
                actions={toolSearch.trim() ? [{ label: uiText('console.clear.search.7a08af'), onClick: () => setToolSearch('') }] : undefined}
              />
            ) : null}
          </div>
        </CollapsibleCard>
      ) : null}

      <CollapsibleCard
        defaultExpanded={false}
        title="MCP"
        subtitle={uiText('console.external.servers.enabled.for.this.agent.e91a40')}
        right={<Chip className="lk-mono">{selectedMcpIds.size}</Chip>}
      >
        <div style={cardContentStyle}>
          <CatalogSearch
            label={uiText('console.search.mcp.servers.ca9629')}
            value={mcpSearch}
            onChange={setMcpSearch}
            placeholder={uiText('console.name.transport.command.or.url.e8dd01')}
            onClear={() => setMcpSearch('')}
          />
          {mcpsQuery.isLoading ? <InlineStatus compact>{uiText('console.loading.configured.mcp.servers.cd7d05')}</InlineStatus> : null}
          {mcpsQuery.isError ? (
            <EmptyState
              icon="Flag"
              title={uiText('console.could.not.load.mcp.servers.420924')}
              description={uiText('console.check.the.local.mcp.configuration.then.refresh.console.ebdc43')}
              tone="error"
              density="inline"
              role="alert"
            />
          ) : null}
          {mcps.map((mcp) => (
            <McpItem key={mcp.id} mcp={mcp} selected={selectedMcpIds.has(mcp.id)} disabled={updateAgent.isPending} onToggle={toggleMcp} />
          ))}
          {!mcpsQuery.isLoading && !mcpsQuery.isError && mcps.length === 0 ? (
            <EmptyState
              icon="Terminal"
              title={mcpSearch.trim() ? uiText('console.no.mcps.match.your.search.c143b9') : uiText('console.no.mcp.servers.configured.2618e3')}
              description={
                mcpSearch.trim()
                  ? uiText('console.search.by.name.transport.command.or.url.bf1017')
                  : uiText('console.configure.servers.in.console.mcp.before.attaching.them.to.c1b180')
              }
              density="inline"
              actions={mcpSearch.trim() ? [{ label: uiText('console.clear.search.7a08af'), onClick: () => setMcpSearch('') }] : undefined}
            />
          ) : null}
        </div>
      </CollapsibleCard>
    </div>
  );
}

function CatalogSearch({
  label,
  value,
  placeholder,
  onChange,
  onClear,
}: {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  onClear: () => void;
}) {
  return (
    <div className="lk-agent-capability-search" style={searchRowStyle}>
      <label style={searchLabelStyle}>
        <span style={searchLabelTextStyle}>{label}</span>
        <input
          aria-label={label}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          style={{ ...inputStyle, width: '100%', minWidth: 0 }}
        />
      </label>
      <Button variant="ghost" size="sm" disabled={!value.trim()} onClick={onClear}>
        {uiText('console.clear.search.7a08af')}
      </Button>
    </div>
  );
}

function McpItem({
  mcp,
  selected,
  disabled,
  onToggle,
}: {
  mcp: McpItemData;
  selected: boolean;
  disabled: boolean;
  onToggle: (id: string, checked: boolean) => void;
}) {
  const transport = mcpTransportLabel(mcp.transport);
  const endpoint = transport === 'stdio' ? [mcp.command, ...(mcp.args ?? [])].filter(Boolean).join(' ') : (mcp.url ?? '');
  return (
    <div style={{ ...itemStyle, borderColor: selected ? 'var(--lk-accent)' : 'var(--lk-border)' }}>
      <Toggle
        on={selected}
        disabled={disabled}
        onChange={(checked) => onToggle(mcp.id, checked)}
        ariaLabel={uiText('console.toggle.mcp.cb1e9f', { value0: mcp.name })}
      />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
          <div title={mcp.name} style={{ ...textWrapStyle, fontSize: 12.5, fontWeight: 600 }}>
            {mcp.name}
          </div>
          <Chip className="lk-mono">{transport}</Chip>
          {mcp.originCapabilityId ? <Chip className="lk-mono">{uiText('components.native.plugin.ef1143')}</Chip> : null}
        </div>
        <div
          className="lk-mono lk-agent-capability-secondary"
          title={endpoint || uiText('console.no.endpoint.configured.813a25')}
          style={{ ...textWrapStyle, fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}
        >
          {endpoint || uiText('console.no.endpoint.configured.813a25')}
        </div>
      </div>
    </div>
  );
}

function SkillSection({
  section,
  selected,
  disabled,
  onToggle,
}: {
  section: Section<SkillResponse>;
  selected: Set<string>;
  disabled: boolean;
  onToggle: (id: string, checked: boolean) => void;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={sectionHeaderStyle}>
        <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
        <span title={section.title} style={{ ...textWrapStyle, fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>
          {section.title}
        </span>
        <Chip className="lk-mono">{section.items.length}</Chip>
      </div>
      {section.items.map((skill) => (
        <div key={skill.id} style={{ ...itemStyle, borderColor: selected.has(skill.id) ? 'var(--lk-accent)' : 'var(--lk-border)' }}>
          <Toggle
            on={selected.has(skill.id)}
            disabled={disabled}
            onChange={(checked) => onToggle(skill.id, checked)}
            ariaLabel={uiText('console.toggle.skill.23acd4', { value0: skill.name })}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div title={skill.name} style={{ ...textWrapStyle, fontSize: 12.5, fontWeight: 600 }}>
              {skill.name}
            </div>
            <div
              className="lk-agent-capability-secondary"
              title={skill.description}
              style={{ ...textWrapStyle, fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}
            >
              {skill.description}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ToolSection({
  section,
  selected,
  disabled,
  collapsed,
  onGroupToggle,
  onGroupPermissionToggle,
  onToggle,
}: {
  section: Section<ToolItem>;
  selected: Set<string>;
  disabled: boolean;
  collapsed: boolean;
  onGroupToggle: () => void;
  onGroupPermissionToggle: (toolIds: string[], checked: boolean) => void;
  onToggle: (id: string, checked: boolean) => void;
}) {
  const toolIds = section.items.filter((tool) => tool.selectable).map((tool) => tool.id);
  const selectedCount = toolIds.filter((toolId) => selected.has(toolId)).length;
  const allSelected = toolIds.length > 0 && selectedCount === toolIds.length;
  const groupLabel = allSelected ? uiText('console.remove.group.4083e6') : uiText('components.allow.group.d5456b');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ ...sectionHeaderStyle, paddingRight: 0 }}>
        <button type="button" style={{ ...sectionHeaderButtonStyle, flex: 1, minWidth: 0, padding: 0 }} aria-expanded={!collapsed} onClick={onGroupToggle}>
          <Icon name={collapsed ? 'ChevR' : 'Chev'} size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
          <Icon name="Tool" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
          <span title={section.title} style={{ ...textWrapStyle, fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>
            {section.title}
          </span>
          <Chip className="lk-mono">
            {selectedCount}/{toolIds.length} {uiText('console.selectable.cea889')} {section.items.length} {uiText('console.visible.5e9fb8')}
          </Chip>
        </button>
        <Toggle
          on={allSelected}
          disabled={disabled || toolIds.length === 0}
          onChange={(checked) => onGroupPermissionToggle(toolIds, checked)}
          label={groupLabel}
          ariaLabel={`${groupLabel} ${section.title}`}
        />
      </div>
      {!collapsed
        ? section.items.map((tool) => (
            <div key={tool.key} style={{ ...itemStyle, borderColor: tool.effective ? 'var(--lk-accent)' : 'var(--lk-border)' }}>
              {tool.selectable || selected.has(tool.id) ? (
                <Toggle
                  on={selected.has(tool.id)}
                  disabled={disabled}
                  onChange={(checked) => onToggle(tool.id, checked)}
                  ariaLabel={uiText('console.toggle.tool.babf29', { value0: tool.name })}
                />
              ) : (
                <Icon name="Tool" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0, marginTop: 2 }} />
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div className="lk-mono" title={tool.name} style={{ ...textWrapStyle, fontSize: 12.5, fontWeight: 600 }}>
                    {tool.name}
                  </div>
                  <Chip className="lk-mono">{tool.origin}</Chip>
                  {tool.ref ? (
                    <Chip className="lk-mono" title={uiText('console.tool.reference.080747')}>
                      {tool.ref}
                    </Chip>
                  ) : null}
                  {tool.runtimeName ? (
                    <Chip className="lk-mono" title={uiText('console.runtime.name.66236f')}>
                      {tool.runtimeName}
                    </Chip>
                  ) : null}
                  {tool.packRef ? (
                    <Chip className="lk-mono" title="Tool pack">
                      {tool.packRef}
                    </Chip>
                  ) : null}
                  <Chip className="lk-mono">{tool.effective ? uiText('components.effective.5d419c') : tool.availability}</Chip>
                  {tool.revision?.version ? <Chip className="lk-mono">v{tool.revision.version}</Chip> : null}
                  {tool.revision?.digest ? (
                    <Chip className="lk-mono" title={tool.revision.digest}>
                      {tool.revision.digest.slice(0, 12)}
                    </Chip>
                  ) : null}
                  {tool.protocolEffect ? <Chip className="lk-mono">{tool.protocolEffect}</Chip> : null}
                </div>
                <div
                  className="lk-mono lk-agent-capability-secondary"
                  title={tool.description}
                  style={{ ...textWrapStyle, fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}
                >
                  {tool.description}
                </div>
                <div style={{ ...textWrapStyle, marginTop: 5, fontSize: 10.5, color: 'var(--lk-fg-2)', lineHeight: 1.4 }}>
                  {tool.reason} · owner: {tool.owner.name ?? tool.owner.type} {uiText('components.scope.bd99de')} {tool.scopes.join(', ')}
                </div>
              </div>
            </div>
          ))
        : null}
    </div>
  );
}

const TOOL_EXECUTION_MODE_OPTIONS: Array<{ value: ToolExecutionMode; label: string; help: string }> = [
  { value: ToolExecutionMode.SYNC, label: 'Sync', help: uiText('console.synchronous.execution.tools.always.block.until.they.complete.3e2732') },
  { value: ToolExecutionMode.ASYNC, label: 'Async', help: uiText('console.allows.background.execution.includes.check.process.and.await.process.201567') },
];

function ToolExecutionModePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: ToolExecutionMode;
  onChange: (value: ToolExecutionMode) => void;
  disabled?: boolean;
}) {
  const currentIndex = TOOL_EXECUTION_MODE_OPTIONS.findIndex((option) => option.value === value);

  const moveSelection = (direction: 1 | -1) => {
    if (disabled) return;
    const nextIndex = (currentIndex + direction + TOOL_EXECUTION_MODE_OPTIONS.length) % TOOL_EXECUTION_MODE_OPTIONS.length;
    onChange(TOOL_EXECUTION_MODE_OPTIONS[nextIndex].value);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('console.tool.execution.mode.d2c4f9')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
          {uiText('console.controls.whether.tools.can.run.in.the.background.or.51e18c')}
        </div>
      </div>
      <div
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 8 }}
        role="radiogroup"
        aria-label={uiText('console.tool.execution.mode.d2c4f9')}
      >
        {TOOL_EXECUTION_MODE_OPTIONS.map((option) => {
          const active = option.value === value;
          return (
            // biome-ignore lint/a11y/useSemanticElements: custom option buttons preserve existing keyboard/click behavior while exposing radio state
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${option.label}: ${option.help}`}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                  event.preventDefault();
                  moveSelection(1);
                }
                if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  moveSelection(-1);
                }
              }}
              style={{
                minHeight: 56,
                padding: '10px 12px',
                borderRadius: 8,
                border: '1px solid',
                borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
                background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                cursor: disabled ? 'not-allowed' : 'pointer',
                textAlign: 'left',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                minWidth: 0,
                color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                opacity: disabled ? 0.65 : 1,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 600, color: active ? 'var(--lk-fg)' : 'var(--lk-fg-2)' }}>{option.label}</span>
              <span style={{ fontSize: 11, lineHeight: 1.4, color: 'var(--lk-fg-3)' }}>{option.help}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function groupSkills(skills: SkillResponse[], groups: Array<{ id: string; name: string }>, queryRaw: string): Array<Section<SkillResponse>> {
  const query = queryRaw.trim().toLowerCase();
  const filtered = skills.filter((skill) => !query || `${skill.name} ${skill.description} ${skill.group?.name ?? ''}`.toLowerCase().includes(query));
  const pluginSkills = filtered.filter((skill) => skill.originCapabilityId);
  const ordinarySkills = filtered.filter((skill) => !skill.originCapabilityId);
  const sections = groups
    .map((group) => ({ id: group.id, title: group.name, items: ordinarySkills.filter((skill) => skill.groupId === group.id) }))
    .filter((section) => section.items.length > 0);
  if (pluginSkills.length > 0) sections.unshift({ id: 'plugins', title: uiText('components.native.plugins.d514dd'), items: pluginSkills });
  const ungrouped = ordinarySkills.filter((skill) => !skill.groupId);
  if (ungrouped.length > 0) sections.push({ id: 'ungrouped', title: uiText('console.no.group.576edc'), items: ungrouped });
  return sections;
}

export function groupTools(tools: ToolItem[], queryRaw: string): Array<Section<ToolItem>> {
  const query = queryRaw.trim().toLowerCase();
  const filtered = tools.filter(
    (tool) =>
      !query ||
      `${tool.name} ${tool.ref ?? ''} ${tool.runtimeName ?? ''} ${tool.packRef ?? ''} ${tool.description} ${tool.group?.name ?? ''} ${tool.origin} ${tool.owner.name ?? tool.owner.type} ${tool.scopes.join(' ')} ${tool.reason}`
        .toLowerCase()
        .includes(query),
  );
  const groups = new Map<string, Section<ToolItem>>();
  for (const tool of filtered) {
    const id = tool.group?.id ?? tool.groupId ?? 'ungrouped';
    const section = groups.get(id) ?? { id, title: tool.group?.name ?? uiText('console.no.group.576edc'), items: [] };
    section.items.push(tool);
    groups.set(id, section);
  }
  return [...groups.values()].sort((a, b) => a.title.localeCompare(b.title));
}

function filterMcps(mcps: McpItemData[], queryRaw: string): McpItemData[] {
  const query = queryRaw.trim().toLowerCase();
  if (!query) return mcps;
  return mcps.filter((mcp) => `${mcp.name} ${mcp.transport} ${mcp.command ?? ''} ${mcp.url ?? ''}`.toLowerCase().includes(query));
}
