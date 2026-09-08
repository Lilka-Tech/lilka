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
};

type AgentToolPermission = { kind: ToolCallPermissionKind.TOOL; toolId: string };
type AgentMcpPermission = { kind: ToolCallPermissionKind.MCP; mcpId: string };
type AgentSkillPermission = { kind: ToolCallPermissionKind.SKILL; skillId: string };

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

function collectPermissionIds(permissions: Array<AgentToolPermission | AgentMcpPermission | AgentSkillPermission>, kind: ToolCallPermissionKind): Set<string> {
  return new Set(
    permissions
      .filter((permission) => permission.kind === kind)
      .map((permission) => {
        if (kind === ToolCallPermissionKind.TOOL) return (permission as AgentToolPermission).toolId;
        if (kind === ToolCallPermissionKind.MCP) return (permission as AgentMcpPermission).mcpId;
        if (kind === ToolCallPermissionKind.SKILL) return (permission as AgentSkillPermission).skillId;
        return '';
      })
      .filter(Boolean),
  );
}

function buildPermissions(toolIds: Set<string>, mcpIds: Set<string>, skillIds: Set<string>) {
  return [
    ...[...toolIds].map((toolId) => ({ kind: ToolCallPermissionKind.TOOL, toolId })),
    ...[...mcpIds].map((mcpId) => ({ kind: ToolCallPermissionKind.MCP, mcpId })),
    ...[...skillIds].map((skillId) => ({ kind: ToolCallPermissionKind.SKILL, skillId })),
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

  const permissions = useMemo(
    () => (agent.toolCallPermissions ?? []) as Array<AgentToolPermission | AgentMcpPermission | AgentSkillPermission>,
    [agent.toolCallPermissions],
  );

  const [selectedSkillIdsDraft, setSelectedSkillIdsDraft] = useState<Set<string>>(() => collectPermissionIds(permissions, ToolCallPermissionKind.SKILL));
  const [selectedToolIdsDraft, setSelectedToolIdsDraft] = useState<Set<string>>(() => collectPermissionIds(permissions, ToolCallPermissionKind.TOOL));
  const [selectedMcpIdsDraft, setSelectedMcpIdsDraft] = useState<Set<string>>(() => collectPermissionIds(permissions, ToolCallPermissionKind.MCP));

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

  const selectedSkillIds = selectedSkillIdsDraft;
  const selectedToolIds = selectedToolIdsDraft;
  const selectedMcpIds = selectedMcpIdsDraft;

  const mcpList = (mcpsQuery.data ?? []) as McpItemData[];
  const catalogTools = useMemo(
    () =>
      ((capabilityCatalogQuery.data ?? []) as CapabilityCatalogResponse).map((item) => ({
        ...item,
        id: item.permission?.kind === 'tool' ? item.permission.id : item.key,
        groupId: item.group.key,
        group: { id: item.group.key, name: item.group.name, slug: item.group.key, icon: item.group.icon ?? null },
      })),
    [capabilityCatalogQuery.data],
  );
  const catalogToolIds = useMemo(() => new Set(catalogTools.filter((tool) => tool.selectable).map((tool) => tool.id)), [catalogTools]);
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
    updateAgent.mutate({ id: agent.id, toolCallPermissions: buildPermissions(selectedToolIds, selectedMcpIds, next) }, { onError: resetCapabilityDrafts });
  };

  const toggleTool = (toolId: string, checked: boolean) => {
    const next = new Set(selectedToolIds);
    if (checked) next.add(toolId);
    else next.delete(toolId);
    setSelectedToolIdsDraft(next);
    updateAgent.mutate({ id: agent.id, toolCallPermissions: buildPermissions(next, selectedMcpIds, selectedSkillIds) }, { onError: resetCapabilityDrafts });
  };

  const toggleToolGroupPermission = (toolIds: string[], checked: boolean) => {
    const next = new Set(selectedToolIds);
    for (const toolId of toolIds) {
      if (checked) next.add(toolId);
      else next.delete(toolId);
    }
    setSelectedToolIdsDraft(next);
    updateAgent.mutate({ id: agent.id, toolCallPermissions: buildPermissions(next, selectedMcpIds, selectedSkillIds) }, { onError: resetCapabilityDrafts });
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
    updateAgent.mutate({ id: agent.id, toolCallPermissions: buildPermissions(selectedToolIds, next, selectedSkillIds) }, { onError: resetCapabilityDrafts });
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

      {isSavingCapability ? <InlineStatus compact>Salvando permissões e modos deste agente.</InlineStatus> : null}
      {updateAgent.isError ? (
        <InlineStatus tone="error" compact>
          Não foi possível salvar as capacidades do agente. {updateAgent.error?.message ?? 'Revise o serviço local e tente novamente.'}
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
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--lk-fg)' }}>Capacidades do agente</span>
        <Chip className="lk-mono">{selectedCatalogToolCount} selecionadas</Chip>
        <Chip className="lk-mono">{automaticCapabilityCount} automáticas</Chip>
        <Chip className="lk-mono">{effectiveCapabilityCount} efetivas</Chip>
        {dynamicCapabilityCount ? <Chip className="lk-mono">{dynamicCapabilityCount} dinâmicas/erro</Chip> : null}
        <Chip className="lk-mono">{selectedMcpIds.size} MCPs</Chip>
        <Chip className="lk-mono">{selectedSkillIds.size} skills</Chip>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--lk-fg-3)' }}>Expanda apenas a categoria que deseja revisar.</span>
      </div>

      <CollapsibleCard
        defaultExpanded={false}
        title="Modos de execução"
        subtitle={
          acpAgent
            ? 'Como Skills e MCPs permitidos chegam ao LLM. Ferramentas nativas não se aplicam a agentes ACP.'
            : 'Como ferramentas, Skills e MCPs permitidos chegam ao LLM.'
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
              No modo assíncrono, as tools <code>check_process</code> e <code>await_process</code> são adicionadas automaticamente ao tool set do agente.
            </InlineStatus>
          ) : null}
          {acpAgent ? null : (
            <AgentCapabilityModePicker
              label="Modo de ferramentas"
              description="Afeta chamadas nativas de ferramentas operacionais (filesystem, git, workspace, etc.)."
              value={toolUseMode}
              disabled={updateAgent.isPending}
              onChange={(value) => updateCapabilityMode('toolUseMode', value)}
            />
          )}
          {acpAgent ? (
            <>
              <InlineStatus compact>
                Agentes ACP recebem MCPs via <code>session/new</code> do protocolo (incluindo <code>lilka-workspace</code> quando permitido). O seletor de modo
                MCP abaixo vale apenas para agentes de modelo interno.
              </InlineStatus>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600 }}>Estratégia de ferramentas ACP</span>
                <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>
                  Controla se o agente usa capacidades nativas do protocolo ACP, o bridge <code>lilka-workspace</code> via MCP, ou ambos.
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
                  <option value="hybrid">Híbrido (nativo + lilka-workspace)</option>
                  <option value="native">Nativo (somente protocolo ACP)</option>
                  <option value="mcp">MCP (somente lilka-workspace)</option>
                </select>
              </label>
            </>
          ) : (
            <AgentCapabilityModePicker
              label="Modo de MCP"
              description="Afeta como ferramentas de servidores MCP anexados chegam ao LLM."
              value={mcpUseMode}
              disabled={updateAgent.isPending}
              onChange={(value) => updateCapabilityMode('mcpUseMode', value)}
            />
          )}
          <AgentCapabilityModePicker
            label="Modo de Skills"
            description="Afeta como o agente descobre e executa skills do catálogo."
            value={skillUseMode}
            disabled={updateAgent.isPending}
            onChange={(value) => updateCapabilityMode('skillUseMode', value)}
          />
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        defaultExpanded
        title="Plugins"
        subtitle="Skills e MCPs nativos Codex/Claude habilitados explicitamente para este agente"
        right={<Chip className="lk-mono">{pluginBindingsQuery.data?.filter((binding) => binding.active).length ?? 0} ativos</Chip>}
      >
        <div style={cardContentStyle}>
          {pluginsQuery.isLoading || pluginBindingsQuery.isLoading ? <InlineStatus compact>Carregando plugins e vínculos.</InlineStatus> : null}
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
                  <span style={{ fontSize: 11, color: ready ? 'var(--lk-ok)' : 'var(--lk-fg-3)' }}>{ready ? 'confiável e ativo' : plugin.status}</span>
                </div>
                <div className="lk-mono" style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                  {plugin.namespace} · {plugin.digest.slice(0, 12)}
                </div>
                {missingSecrets.length ? (
                  <InlineStatus compact tone="warning">
                    Secrets pendentes no Console: {missingSecrets.join(', ')}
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
                        ariaLabel={`${binding?.active ? 'Desativar' : 'Ativar'} ${component.namespace}`}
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
                {!components.length ? <InlineStatus compact>O plugin não possui Skills ou MCPs executáveis na v1.</InlineStatus> : null}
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
              title="Nenhum plugin instalado"
              description="Importe e aprove um plugin no Console para disponibilizá-lo neste agente."
              density="inline"
            />
          ) : null}
        </div>
      </CollapsibleCard>

      <CollapsibleCard
        defaultExpanded={false}
        title="Skills"
        subtitle="Pacotes de comportamento vinculados a este agente"
        right={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Chip className="lk-mono">{selectedSkillIds.size}</Chip>
            <Toggle on={showInvalid} onChange={setShowInvalid} label="Inválidas" ariaLabel="Mostrar skills inválidas" />
            {onOpenSkills ? (
              <Button size="sm" leftIcon={<Icon name="Sparkles" size="sm" />} onClick={onOpenSkills}>
                Catálogo
              </Button>
            ) : null}
          </div>
        }
      >
        <div style={cardContentStyle}>
          <CatalogSearch
            label="Buscar skill"
            value={skillSearch}
            onChange={setSkillSearch}
            placeholder="Nome, descrição ou grupo"
            onClear={() => setSkillSearch('')}
          />
          {skillsQuery.isLoading || skillGroupsQuery.isLoading ? <InlineStatus compact>Carregando skills e grupos do catálogo local.</InlineStatus> : null}
          {skillsCatalogError ? (
            <EmptyState
              icon="Flag"
              title="Não foi possível carregar skills"
              description="Atualize a Console depois de verificar o catálogo local de skills e seus grupos."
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
              title={skillSearch.trim() ? 'Nenhuma skill corresponde à busca' : 'Nenhuma skill disponível'}
              description={
                skillSearch.trim()
                  ? 'Ajuste o termo para procurar por nome, descrição ou grupo.'
                  : 'Quando o catálogo local tiver skills válidas, elas poderão ser vinculadas a este agente aqui.'
              }
              density="inline"
              actions={skillSearch.trim() ? [{ label: 'Limpar busca', onClick: () => setSkillSearch('') }] : undefined}
            />
          ) : null}
        </div>
      </CollapsibleCard>

      {acpAgent ? null : (
        <CollapsibleCard
          defaultExpanded={false}
          title="Ferramentas"
          subtitle="Chamadas nativas liberadas para este agente"
          right={<Chip className="lk-mono">{selectedCatalogToolCount}</Chip>}
        >
          <div style={cardContentStyle}>
            <CatalogSearch
              label="Buscar ferramenta"
              value={toolSearch}
              onChange={setToolSearch}
              placeholder="Nome, referência, nome de execução ou grupo"
              onClear={() => setToolSearch('')}
            />
            {capabilityCatalogQuery.isLoading ? <InlineStatus compact>Carregando ferramentas e grupos disponíveis para agentes.</InlineStatus> : null}
            {toolsCatalogError ? (
              <EmptyState
                icon="Flag"
                title="Não foi possível carregar ferramentas"
                description="Atualize a Console depois de verificar o catálogo local de ferramentas e seus grupos."
                tone="error"
                density="inline"
                role="alert"
              />
            ) : null}
            {toolSections.map((section) => (
              <ToolSection
                key={section.id}
                section={section}
                selected={selectedToolIds}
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
                title={toolSearch.trim() ? 'Nenhuma ferramenta corresponde à busca' : 'Nenhuma ferramenta disponível'}
                description={
                  toolSearch.trim()
                    ? 'Ajuste o termo para procurar por nome, descrição, grupo ou slug.'
                    : 'Quando ferramentas nativas estiverem registradas, elas poderão ser liberadas para este agente aqui.'
                }
                density="inline"
                actions={toolSearch.trim() ? [{ label: 'Limpar busca', onClick: () => setToolSearch('') }] : undefined}
              />
            ) : null}
          </div>
        </CollapsibleCard>
      )}

      {acpAgent ? (
        <CollapsibleCard defaultExpanded={false} title="Ferramentas ACP" subtitle="Permissões disponibilizadas pela estratégia ACP selecionada">
          <div style={cardContentStyle}>
            <InlineStatus compact>
              No modo nativo, <code>file_read</code> autoriza leitura, <code>file_write</code> autoriza escrita e <code>run_shell</code> autoriza terminal. No
              modo MCP, as ferramentas selecionadas são expostas pela bridge Lilka. O modo híbrido combina os dois caminhos, sem duplicar essas operações
              nativas. Tools personalizadas precisam estar prontas e exigem modo MCP ou híbrido.
            </InlineStatus>
            <CatalogSearch
              label="Buscar ferramenta"
              value={toolSearch}
              onChange={setToolSearch}
              placeholder="Nome, referência, nome de execução ou grupo"
              onClear={() => setToolSearch('')}
            />
            {capabilityCatalogQuery.isLoading ? <InlineStatus compact>Carregando ferramentas e grupos disponíveis para agentes.</InlineStatus> : null}
            {toolsCatalogError ? (
              <EmptyState
                icon="Flag"
                title="Não foi possível carregar ferramentas"
                description="Atualize a Console depois de verificar o catálogo local de ferramentas e seus grupos."
                tone="error"
                density="inline"
                role="alert"
              />
            ) : null}
            {toolSections.map((section) => (
              <ToolSection
                key={section.id}
                section={section}
                selected={selectedToolIds}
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
                title={toolSearch.trim() ? 'Nenhuma ferramenta corresponde à busca' : 'Nenhuma ferramenta disponível'}
                description={
                  toolSearch.trim()
                    ? 'Ajuste o termo para procurar por nome, descrição, grupo ou slug.'
                    : 'Quando ferramentas nativas estiverem registradas, elas poderão ser liberadas para este agente aqui.'
                }
                density="inline"
                actions={toolSearch.trim() ? [{ label: 'Limpar busca', onClick: () => setToolSearch('') }] : undefined}
              />
            ) : null}
          </div>
        </CollapsibleCard>
      ) : null}

      <CollapsibleCard
        defaultExpanded={false}
        title="MCP"
        subtitle="Servidores externos habilitados para este agente"
        right={<Chip className="lk-mono">{selectedMcpIds.size}</Chip>}
      >
        <div style={cardContentStyle}>
          <CatalogSearch
            label="Buscar servidor MCP"
            value={mcpSearch}
            onChange={setMcpSearch}
            placeholder="Nome, transporte, comando ou URL"
            onClear={() => setMcpSearch('')}
          />
          {mcpsQuery.isLoading ? <InlineStatus compact>Carregando servidores MCP configurados.</InlineStatus> : null}
          {mcpsQuery.isError ? (
            <EmptyState
              icon="Flag"
              title="Não foi possível carregar servidores MCP"
              description="Atualize a Console depois de verificar a configuração local de MCP."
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
              title={mcpSearch.trim() ? 'Nenhum MCP corresponde à busca' : 'Nenhum servidor MCP configurado'}
              description={
                mcpSearch.trim()
                  ? 'Ajuste o termo para procurar por nome, transporte, comando ou URL.'
                  : 'Configure servidores em Console > MCP antes de anexá-los a este agente.'
              }
              density="inline"
              actions={mcpSearch.trim() ? [{ label: 'Limpar busca', onClick: () => setMcpSearch('') }] : undefined}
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
        Limpar busca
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
      <Toggle on={selected} disabled={disabled} onChange={(checked) => onToggle(mcp.id, checked)} ariaLabel={`Alternar MCP ${mcp.name}`} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
          <div title={mcp.name} style={{ ...textWrapStyle, fontSize: 12.5, fontWeight: 600 }}>
            {mcp.name}
          </div>
          <Chip className="lk-mono">{transport}</Chip>
          {mcp.originCapabilityId ? <Chip className="lk-mono">plugin nativo</Chip> : null}
        </div>
        <div
          className="lk-mono lk-agent-capability-secondary"
          title={endpoint || 'Sem endpoint configurado'}
          style={{ ...textWrapStyle, fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}
        >
          {endpoint || 'Sem endpoint configurado'}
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
            ariaLabel={`Alternar skill ${skill.name}`}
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
  const groupLabel = allSelected ? 'Remover grupo' : 'Permitir grupo';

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
            {selectedCount}/{toolIds.length} selecionáveis · {section.items.length} visíveis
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
                  ariaLabel={`Alternar ferramenta ${tool.name}`}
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
                    <Chip className="lk-mono" title="Referência da tool">
                      {tool.ref}
                    </Chip>
                  ) : null}
                  {tool.runtimeName ? (
                    <Chip className="lk-mono" title="Nome de execução">
                      {tool.runtimeName}
                    </Chip>
                  ) : null}
                  {tool.packRef ? (
                    <Chip className="lk-mono" title="Tool pack">
                      {tool.packRef}
                    </Chip>
                  ) : null}
                  <Chip className="lk-mono">{tool.effective ? 'efetiva' : tool.availability}</Chip>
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
                  {tool.reason} · owner: {tool.owner.name ?? tool.owner.type} · escopo: {tool.scopes.join(', ')}
                </div>
              </div>
            </div>
          ))
        : null}
    </div>
  );
}

const TOOL_EXECUTION_MODE_OPTIONS: Array<{ value: ToolExecutionMode; label: string; help: string }> = [
  { value: ToolExecutionMode.SYNC, label: 'Sync', help: 'Execução síncrona. Tools sempre bloqueiam até completar.' },
  { value: ToolExecutionMode.ASYNC, label: 'Async', help: 'Permite execução em background. Inclui check_process e await_process.' },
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
        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--lk-fg)' }}>Modo de execução de tools</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
          Controla se ferramentas podem executar em background ou se sempre bloqueiam o agente.
        </div>
      </div>
      <div
        style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 8 }}
        role="radiogroup"
        aria-label="Modo de execução de tools"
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
  if (pluginSkills.length > 0) sections.unshift({ id: 'plugins', title: 'Plugins nativos', items: pluginSkills });
  const ungrouped = ordinarySkills.filter((skill) => !skill.groupId);
  if (ungrouped.length > 0) sections.push({ id: 'ungrouped', title: 'Sem grupo', items: ungrouped });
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
    const section = groups.get(id) ?? { id, title: tool.group?.name ?? 'Sem grupo', items: [] };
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
