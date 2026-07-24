import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { AgentCapabilityModePicker, resolveAgentCapabilityMode } from '@/client/lilka/components/molecules/AgentCapabilityModePicker';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { isAcpAgent } from '@/client/lilka/features/agents/agentPresentation';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/dtos/agent.dto';
import type { SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';
import type { ToolResponse } from '@/server/lilka/tools/inbound/dtos/tool.dto';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { filterConsoleToolCatalog } from '../../toolCatalogFilters';
import { PromptTab } from './PromptTab';

export interface SkillsTabProps {
  agent: AgentResponse;
  onOpenSkills?: () => void;
}

type ToolItem = {
  id: string;
  name: string;
  description: string;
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

type CapabilityDialogId = 'prompt' | 'skills' | 'tools' | 'mcp';

const rootStyle: CSSProperties = {
  height: '100%',
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: 'clamp(12px, 4vw, 20px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
};

const textWrapStyle: CSSProperties = {
  minWidth: 0,
  overflowWrap: 'anywhere',
  wordBreak: 'break-word',
};

const capabilityNavStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))',
  gap: 8,
  flexShrink: 0,
  minWidth: 0,
};

const capabilityTabButtonStyle: CSSProperties = {
  minHeight: 72,
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  textAlign: 'left',
  minWidth: 0,
  overflow: 'hidden',
};

const panelStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
  boxShadow: 'var(--lk-sh-1)',
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  flex: 1,
};

const panelHeaderStyle: CSSProperties = {
  padding: '12px 16px',
  borderBottom: '1px solid var(--lk-divider)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
  minWidth: 0,
};

const panelContentStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  overflow: 'auto',
  minHeight: 0,
  minWidth: 0,
};

const capabilityModesCardStyle: CSSProperties = {
  ...panelStyle,
  flex: '0 0 auto',
};

const capabilityModesContentStyle: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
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
};

const dialogBackdropStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 90,
  display: 'grid',
  placeItems: 'center',
  padding: 'clamp(8px, 4vw, 24px)',
  background: 'oklch(0.18 0.012 300 / 0.58)',
  backdropFilter: 'blur(14px)',
  overflow: 'auto',
};

const dialogBackdropButtonStyle: CSSProperties = {
  position: 'absolute',
  inset: 0,
  border: 0,
  background: 'transparent',
  cursor: 'default',
  padding: 0,
};

const dialogStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  width: 'min(1120px, 100%)',
  height: 'min(820px, calc(100dvh - 16px))',
  minHeight: 0,
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  boxShadow: 'var(--lk-sh-pop)',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const dialogHeaderStyle: CSSProperties = {
  padding: '14px 16px',
  borderBottom: '1px solid var(--lk-border)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  minWidth: 0,
  flexShrink: 0,
  flexWrap: 'wrap',
};

const dialogActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  justifyContent: 'flex-end',
  flexWrap: 'wrap',
  marginLeft: 'auto',
  minWidth: 0,
};

const dialogBodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflow: 'hidden',
  background: 'var(--lk-bg-2)',
};

const dialogListContentStyle: CSSProperties = {
  ...panelContentStyle,
  height: '100%',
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

  .lk-agent-capability-dialog-header {
    align-items: flex-start !important;
  }

  .lk-agent-capability-dialog-actions {
    order: 3;
    width: 100%;
    justify-content: flex-start !important;
    margin-left: 0 !important;
  }
}
`;

export function SkillsTab({ agent, onOpenSkills }: SkillsTabProps) {
  const acpAgent = isAcpAgent(agent);
  const utils = trpc.useUtils();
  const [showInvalid, setShowInvalid] = useState(false);
  const [openCapabilityDialog, setOpenCapabilityDialog] = useState<CapabilityDialogId | null>(null);
  const [skillSearch, setSkillSearch] = useState('');
  const [toolSearch, setToolSearch] = useState('');
  const [mcpSearch, setMcpSearch] = useState('');
  const [collapsedToolGroupIds, setCollapsedToolGroupIds] = useState<Set<string>>(() => new Set());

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
  const toolsQuery = trpc.toolRouter.queryTools.useQuery();
  const toolGroupsQuery = trpc.toolGroupRouter.queryToolGroups.useQuery();
  const mcpsQuery = trpc.mcpRouter.queryMcps.useQuery();
  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => {
      void utils.agentRouter.queryAgents.invalidate();
      void utils.agentRouter.queryAgentById.invalidate({ id: agent.id });
    },
  });

  const selectedSkillIdsFromAgent = useMemo(() => collectPermissionIds(permissions, ToolCallPermissionKind.SKILL), [permissions]);
  const selectedToolIdsFromAgent = useMemo(() => collectPermissionIds(permissions, ToolCallPermissionKind.TOOL), [permissions]);
  const selectedMcpIdsFromAgent = useMemo(() => collectPermissionIds(permissions, ToolCallPermissionKind.MCP), [permissions]);

  const selectedSkillIds = selectedSkillIdsDraft;
  const selectedToolIds = selectedToolIdsDraft;
  const selectedMcpIds = selectedMcpIdsDraft;

  const mcpList = (mcpsQuery.data ?? []) as McpItemData[];
  const toolList = (toolsQuery.data ?? []) as ToolResponse[];
  const mcpNames = useMemo(() => mcpList.map((mcp) => mcp.name), [mcpList]);
  const catalogTools = useMemo(() => filterConsoleToolCatalog(toolList as ToolItem[], mcpNames), [mcpNames, toolList]);
  const catalogToolIds = useMemo(() => new Set(catalogTools.map((tool) => tool.id)), [catalogTools]);
  const selectedCatalogToolCount = useMemo(() => [...selectedToolIds].filter((toolId) => catalogToolIds.has(toolId)).length, [catalogToolIds, selectedToolIds]);
  const promptTokens = Math.round((agent.systemPrompt?.length ?? 0) / 4);

  const capabilityLaunchers: Array<{ id: CapabilityDialogId; label: string; icon: IconName; badge: string; description: string }> = [
    { id: 'prompt', label: 'Prompt do sistema', icon: 'File', badge: `~${promptTokens} tok`, description: 'Instruções base e limites de comportamento' },
    {
      id: 'skills',
      label: 'Skills',
      icon: 'Sparkles',
      badge: `${selectedSkillIds.size}`,
      description: 'Pacotes de comportamento habilitados',
    },
    {
      id: 'tools',
      label: 'Ferramentas',
      icon: 'Tool',
      badge: `${selectedCatalogToolCount}`,
      description: acpAgent ? 'Filesystem/Git/Shell habilitam capacidades fs/terminal via ACP' : 'Chamadas nativas permitidas',
    },
    { id: 'mcp', label: 'MCP', icon: 'Terminal', badge: `${selectedMcpIds.size}`, description: 'Servidores externos anexados' },
  ];

  const skillSections = useMemo(
    () => groupSkills(skillsQuery.data ?? [], skillGroupsQuery.data ?? [], skillSearch),
    [skillGroupsQuery.data, skillSearch, skillsQuery.data],
  );

  const toolSections = useMemo(
    () => groupTools(catalogTools, (toolGroupsQuery.data ?? []) as Array<{ id: string; name: string; slug: string }>, toolSearch),
    [catalogTools, toolGroupsQuery.data, toolSearch],
  );

  const mcps = useMemo(() => filterMcps(mcpList, mcpSearch), [mcpList, mcpSearch]);
  const skillsCatalogError = skillsQuery.isError || skillGroupsQuery.isError;
  const toolsCatalogError = toolsQuery.isError || toolGroupsQuery.isError;
  const isSavingCapability = updateAgent.isPending;

  const capabilitySaveStatus =
    isSavingCapability || updateAgent.isError ? (
      <InlineStatus tone={updateAgent.isError ? 'error' : 'info'} compact>
        {updateAgent.isError
          ? `Não foi possível salvar esta capacidade. ${updateAgent.error?.message ?? 'Revise o serviço local e tente novamente.'}`
          : 'Salvando alterações deste agente.'}
      </InlineStatus>
    ) : null;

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

  const toggleSkill = (skillId: string, checked: boolean) => {
    const next = new Set(selectedSkillIds);
    if (checked) next.add(skillId);
    else next.delete(skillId);
    setSelectedSkillIdsDraft(next);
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
    <div style={rootStyle}>
      <style>{skillsTabCss}</style>
      <div style={capabilityModesCardStyle}>
        <div style={panelHeaderStyle}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Modo de capacidades</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>
              {acpAgent
                ? 'Define como Skills e MCPs permitidos chegam ao LLM. Ferramentas nativas não são compatíveis com agentes ACP.'
                : 'Define como ferramentas, Skills e MCPs permitidos chegam ao LLM'}
            </div>
          </div>
        </div>
        <div style={capabilityModesContentStyle}>
          {acpAgent ? null : (
            <AgentCapabilityModePicker
              label="Modo de ferramentas"
              description="Afeta chamadas nativas de ferramentas operacionais (filesystem, git, workspace, etc.)."
              value={toolUseMode}
              disabled={updateAgent.isPending}
              onChange={(value) => updateCapabilityMode('toolUseMode', value)}
            />
          )}
          <AgentCapabilityModePicker
            label="Modo de MCP"
            description="Afeta como ferramentas de servidores MCP anexados chegam ao LLM."
            value={mcpUseMode}
            disabled={updateAgent.isPending}
            onChange={(value) => updateCapabilityMode('mcpUseMode', value)}
          />
          <AgentCapabilityModePicker
            label="Modo de Skills"
            description="Afeta como o agente descobre e executa skills do catálogo."
            value={skillUseMode}
            disabled={updateAgent.isPending}
            onChange={(value) => updateCapabilityMode('skillUseMode', value)}
          />
        </div>
      </div>

      {isSavingCapability ? <InlineStatus compact>Salvando permissões e modos deste agente.</InlineStatus> : null}
      {updateAgent.isError ? (
        <InlineStatus tone="error" compact>
          Não foi possível salvar as capacidades do agente. {updateAgent.error?.message ?? 'Revise o serviço local e tente novamente.'}
        </InlineStatus>
      ) : null}

      <div style={capabilityNavStyle}>
        {capabilityLaunchers.map((capability) => (
          <button
            key={capability.id}
            type="button"
            onClick={() => setOpenCapabilityDialog(capability.id)}
            aria-haspopup="dialog"
            style={capabilityTabButtonStyle}
          >
            <Icon name={capability.icon} size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                  {capability.label}
                </span>
                <Chip className="lk-mono">{capability.badge}</Chip>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{capability.description}</div>
            </div>
            <Icon name="ChevR" size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
          </button>
        ))}
      </div>

      {openCapabilityDialog === 'prompt' && (
        <CapabilityDialog
          title="Prompt do sistema"
          description="Instruções base que orientam todo comportamento do agente"
          icon="File"
          onClose={() => setOpenCapabilityDialog(null)}
        >
          <PromptTab agent={agent} />
        </CapabilityDialog>
      )}

      {openCapabilityDialog === 'skills' && (
        <CapabilityDialog
          title="Skills"
          description="Agrupadas e vinculadas a este agente"
          icon="Sparkles"
          onClose={() => setOpenCapabilityDialog(null)}
          actions={
            <>
              <Toggle on={showInvalid} onChange={setShowInvalid} label="Inválidas" ariaLabel="Mostrar skills inválidas" />
              {onOpenSkills && (
                <Button size="sm" leftIcon={<Icon name="Sparkles" size="sm" />} onClick={onOpenSkills}>
                  Catálogo
                </Button>
              )}
            </>
          }
          status={capabilitySaveStatus}
        >
          <div style={dialogListContentStyle}>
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
        </CapabilityDialog>
      )}

      {openCapabilityDialog === 'tools' && (
        <CapabilityDialog
          title="Ferramentas"
          description={
            acpAgent ? 'Sinaliza capacidades fs/terminal ao processo ACP externo (sem function-calling direto)' : 'Chamadas nativas liberadas para este agente'
          }
          icon="Tool"
          onClose={() => setOpenCapabilityDialog(null)}
          actions={<Chip className="lk-mono">{selectedCatalogToolCount}</Chip>}
          status={capabilitySaveStatus}
        >
          <div style={dialogListContentStyle}>
            {acpAgent ? (
              <InlineStatus compact>
                Agentes ACP não fazem function-calling direto. Selecionar ferramentas de <strong>Filesystem</strong> concede a capacidade <code>fs</code>{' '}
                (leitura/escrita de arquivos) ao processo externo; selecionar <strong>Git</strong> ou <code>run_shell</code> concede a capacidade{' '}
                <code>terminal</code>. As demais ferramentas continuam listadas aqui, mas são ignoradas pelo protocolo ACP.
              </InlineStatus>
            ) : null}
            <CatalogSearch
              label="Buscar ferramenta"
              value={toolSearch}
              onChange={setToolSearch}
              placeholder="Nome, descrição, grupo ou slug"
              onClear={() => setToolSearch('')}
            />
            {toolsQuery.isLoading || toolGroupsQuery.isLoading ? (
              <InlineStatus compact>Carregando ferramentas e grupos disponíveis para agentes.</InlineStatus>
            ) : null}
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
            {!toolsQuery.isLoading && !toolsCatalogError && toolSections.length === 0 ? (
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
        </CapabilityDialog>
      )}

      {openCapabilityDialog === 'mcp' && (
        <CapabilityDialog
          title="MCP"
          description="Servidores externos habilitados para este agente"
          icon="Terminal"
          onClose={() => setOpenCapabilityDialog(null)}
          actions={<Chip className="lk-mono">{selectedMcpIds.size}</Chip>}
          status={capabilitySaveStatus}
        >
          <div style={dialogListContentStyle}>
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
        </CapabilityDialog>
      )}
    </div>
  );
}

function CapabilityDialog({
  title,
  description,
  icon,
  actions,
  status,
  children,
  onClose,
}: {
  title: string;
  description: string;
  icon: IconName;
  actions?: ReactNode;
  status?: ReactNode;
  children: ReactNode;
  onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      if (event.key === 'Tab') {
        const focusable = dialogRef.current
          ? Array.from(
              dialogRef.current.querySelectorAll<HTMLElement>(
                'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
              ),
            ).filter((element) => element.offsetParent !== null)
          : [];
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previousFocusRef.current?.focus({ preventScroll: true });
    };
  }, [onClose]);

  return (
    <div style={dialogBackdropStyle}>
      <button type="button" tabIndex={-1} aria-label={`Fechar \${title} pelo fundo`} onClick={onClose} style={dialogBackdropButtonStyle} />
      <div ref={dialogRef} style={dialogStyle} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}>
        <div className="lk-agent-capability-dialog-header" style={dialogHeaderStyle}>
          <Icon name={icon} size="sm" style={{ color: 'var(--lk-fg-3)', flexShrink: 0 }} />
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <div id={titleId} style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {title}
            </div>
            <div id={descriptionId} style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2, lineHeight: 1.35, overflowWrap: 'anywhere' }}>
              {description}
            </div>
          </div>
          {actions && (
            <div className="lk-agent-capability-dialog-actions" style={dialogActionsStyle}>
              {actions}
            </div>
          )}
          <Button ref={closeButtonRef} variant="ghost" size="sm" iconOnly aria-label={`Fechar \${title}`} onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        </div>
        {status ? <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--lk-divider)' }}>{status}</div> : null}
        <div style={dialogBodyStyle}>{children}</div>
      </div>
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
      <Toggle on={selected} disabled={disabled} onChange={(checked) => onToggle(mcp.id, checked)} ariaLabel={`Alternar MCP \${mcp.name}`} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
          <div title={mcp.name} style={{ ...textWrapStyle, fontSize: 12.5, fontWeight: 600 }}>
            {mcp.name}
          </div>
          <Chip className="lk-mono">{transport}</Chip>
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
            ariaLabel={`Alternar skill \${skill.name}`}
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
  const toolIds = section.items.map((tool) => tool.id);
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
            {selectedCount}/{section.items.length}
          </Chip>
        </button>
        <Toggle
          on={allSelected}
          disabled={disabled || toolIds.length === 0}
          onChange={(checked) => onGroupPermissionToggle(toolIds, checked)}
          label={groupLabel}
          ariaLabel={`\${groupLabel} \${section.title}`}
        />
      </div>
      {!collapsed
        ? section.items.map((tool) => (
            <div key={tool.id} style={{ ...itemStyle, borderColor: selected.has(tool.id) ? 'var(--lk-accent)' : 'var(--lk-border)' }}>
              <Toggle
                on={selected.has(tool.id)}
                disabled={disabled}
                onChange={(checked) => onToggle(tool.id, checked)}
                ariaLabel={`Alternar ferramenta \${tool.name}`}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="lk-mono" title={tool.name} style={{ ...textWrapStyle, fontSize: 12.5, fontWeight: 600 }}>
                  {tool.name}
                </div>
                <div
                  className="lk-mono lk-agent-capability-secondary"
                  title={tool.description}
                  style={{ ...textWrapStyle, fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}
                >
                  {tool.description}
                </div>
              </div>
            </div>
          ))
        : null}
    </div>
  );
}

function groupSkills(skills: SkillResponse[], groups: Array<{ id: string; name: string }>, queryRaw: string): Array<Section<SkillResponse>> {
  const query = queryRaw.trim().toLowerCase();
  const filtered = skills.filter((_skill) => !query || `\${skill.name} \${skill.description} \${skill.group?.name ?? ''}`.toLowerCase().includes(query));
  const sections = groups
    .map((group) => ({ id: group.id, title: group.name, items: filtered.filter((skill) => skill.groupId === group.id) }))
    .filter((section) => section.items.length > 0);
  const ungrouped = filtered.filter((skill) => !skill.groupId);
  if (ungrouped.length > 0) sections.push({ id: 'ungrouped', title: 'Sem grupo', items: ungrouped });
  return sections;
}

function groupTools(tools: ToolItem[], groups: Array<{ id: string; name: string; slug: string }>, queryRaw: string): Array<Section<ToolItem>> {
  const query = queryRaw.trim().toLowerCase();
  const filtered = tools.filter(
    (_tool) => !query || `\${tool.name} \${tool.description} \${tool.group?.name ?? ''} \${tool.group?.slug ?? ''}`.toLowerCase().includes(query),
  );
  const sections = groups
    .map((group) => ({ id: group.id, title: group.name, items: filtered.filter((tool) => tool.groupId === group.id || tool.group?.id === group.id) }))
    .filter((section) => section.items.length > 0);
  const groupedIds = new Set(sections.flatMap((section) => section.items.map((tool) => tool.id)));
  const ungrouped = filtered.filter((tool) => !groupedIds.has(tool.id));
  if (ungrouped.length > 0) sections.push({ id: 'ungrouped', title: 'Sem grupo', items: ungrouped });
  return sections;
}

function filterMcps(mcps: McpItemData[], queryRaw: string): McpItemData[] {
  const query = queryRaw.trim().toLowerCase();
  if (!query) return mcps;
  return mcps.filter((_mcp) => `\${mcp.name} \${mcp.transport} \${mcp.command ?? ''} \${mcp.url ?? ''}`.toLowerCase().includes(query));
}
