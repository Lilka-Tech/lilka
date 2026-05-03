import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { SkillResponse } from '@/server/lilka/skills/inbound/response-dtos/skill.response-dto';
import { filterConsoleToolCatalog } from '../../toolCatalogFilters';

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

type McpItemData = {
  id: string;
  name: string;
  transport: 'sse' | 'stdio';
  command?: string | null;
  args?: string[] | null;
  url?: string | null;
};

type Section<T> = {
  id: string;
  title: string;
  items: T[];
};

type CapabilityTabId = 'skills' | 'tools' | 'mcp';

const rootStyle: CSSProperties = {
  height: '100%',
  overflow: 'hidden',
  padding: 20,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minWidth: 0,
};

const capabilityNavStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))',
  gap: 8,
  flexShrink: 0,
  minWidth: 0,
};

const capabilityTabButtonStyle: CSSProperties = {
  minHeight: 56,
  padding: '10px 12px',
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

const panelActionsStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
};

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 2px 2px',
  minWidth: 0,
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
};

export function SkillsTab({ agent, onOpenSkills }: SkillsTabProps) {
  const utils = trpc.useUtils();
  const [showInvalid, setShowInvalid] = useState(false);
  const [activeCapability, setActiveCapability] = useState<CapabilityTabId>('skills');
  const [skillSearch, setSkillSearch] = useState('');
  const [toolSearch, setToolSearch] = useState('');
  const [mcpSearch, setMcpSearch] = useState('');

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

  const selectedSkillIds = useMemo(() => new Set((agent.skills ?? []).map((skill) => skill.id)), [agent.skills]);
  const selectedToolIds = useMemo(() => new Set((agent.toolPermissions ?? []).map((permission) => permission.toolId)), [agent.toolPermissions]);
  const selectedMcpIds = useMemo(() => new Set((agent.mcpPermissions ?? []).map((permission) => permission.mcpId)), [agent.mcpPermissions]);
  const mcpNames = useMemo(() => (mcpsQuery.data ?? []).map((mcp) => mcp.name), [mcpsQuery.data]);
  const catalogTools = useMemo(() => filterConsoleToolCatalog((toolsQuery.data ?? []) as ToolItem[], mcpNames), [mcpNames, toolsQuery.data]);
  const catalogToolIds = useMemo(() => new Set(catalogTools.map((tool) => tool.id)), [catalogTools]);
  const selectedCatalogToolCount = useMemo(
    () => (agent.toolPermissions ?? []).filter((permission) => catalogToolIds.has(permission.toolId)).length,
    [agent.toolPermissions, catalogToolIds],
  );
  const capabilityTabs: Array<{ id: CapabilityTabId; label: string; icon: IconName; count: number; description: string }> = [
    { id: 'skills', label: 'Skills', icon: 'Sparkles', count: selectedSkillIds.size, description: 'Pacotes de comportamento' },
    { id: 'tools', label: 'Tools', icon: 'Tool', count: selectedCatalogToolCount, description: 'Function calls nativas' },
    { id: 'mcp', label: 'MCP', icon: 'Terminal', count: selectedMcpIds.size, description: 'Servidores anexados' },
  ];
  const skillSections = useMemo(
    () => groupSkills(skillsQuery.data ?? [], skillGroupsQuery.data ?? [], skillSearch),
    [skillGroupsQuery.data, skillSearch, skillsQuery.data],
  );
  const toolSections = useMemo(
    () => groupTools(catalogTools, (toolGroupsQuery.data ?? []) as Array<{ id: string; name: string; slug: string }>, toolSearch),
    [catalogTools, toolGroupsQuery.data, toolSearch],
  );
  const mcps = useMemo(() => filterMcps(mcpsQuery.data ?? [], mcpSearch), [mcpSearch, mcpsQuery.data]);

  const toggleSkill = (skillId: string, checked: boolean) => {
    const next = new Set(selectedSkillIds);
    if (checked) next.add(skillId);
    else next.delete(skillId);
    updateAgent.mutate({ id: agent.id, skillIds: [...next] });
  };

  const toggleTool = (toolId: string, checked: boolean) => {
    const next = new Set(selectedToolIds);
    if (checked) next.add(toolId);
    else next.delete(toolId);
    updateAgent.mutate({ id: agent.id, toolPermissions: [...next].map((id) => ({ toolId: id })) });
  };

  const toggleMcp = (mcpId: string, checked: boolean) => {
    const next = new Set(selectedMcpIds);
    if (checked) next.add(mcpId);
    else next.delete(mcpId);
    updateAgent.mutate({ id: agent.id, mcpPermissions: [...next].map((id) => ({ mcpId: id })) });
  };

  return (
    <div style={rootStyle}>
      <div style={capabilityNavStyle} role="tablist" aria-label="Capacidades do agente">
        {capabilityTabs.map((capability) => {
          const active = activeCapability === capability.id;
          return (
            <button
              key={capability.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveCapability(capability.id)}
              style={{
                ...capabilityTabButtonStyle,
                borderColor: active ? 'var(--lk-accent)' : 'var(--lk-border)',
                background: active ? 'var(--lk-accent-soft)' : 'var(--lk-panel)',
              }}
            >
              <Icon name={capability.icon} size="sm" style={{ color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)', flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{capability.label}</span>
                  <Chip className="lk-mono">{capability.count}</Chip>
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {capability.description}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {activeCapability === 'skills' && (
        <div style={panelStyle} role="tabpanel">
          <div style={panelHeaderStyle}>
            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Skills</div>
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>Agrupadas e vinculadas a este agente</div>
            </div>
            <div style={panelActionsStyle}>
              <Toggle on={showInvalid} onChange={setShowInvalid} label="Inválidas" ariaLabel="Mostrar skills inválidas" />
              {onOpenSkills && (
                <Button size="sm" leftIcon={<Icon name="Sparkles" size="sm" />} onClick={onOpenSkills}>
                  Catálogo
                </Button>
              )}
            </div>
          </div>
          <div style={panelContentStyle}>
            <input value={skillSearch} onChange={(event) => setSkillSearch(event.target.value)} placeholder="Buscar skill..." style={inputStyle} />
            {skillsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando skills...</div>}
            {skillSections.map((section) => (
              <SkillSection key={section.id} section={section} selected={selectedSkillIds} disabled={updateAgent.isPending} onToggle={toggleSkill} />
            ))}
            {!skillsQuery.isLoading && skillSections.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhuma skill encontrada.</div>}
          </div>
        </div>
      )}

      {activeCapability === 'tools' && (
        <div style={panelStyle} role="tabpanel">
          <div style={panelHeaderStyle}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Tools</div>
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>Function calls nativas liberadas para este agente</div>
            </div>
            <Chip className="lk-mono">{selectedCatalogToolCount}</Chip>
          </div>
          <div style={panelContentStyle}>
            <input value={toolSearch} onChange={(event) => setToolSearch(event.target.value)} placeholder="Buscar tool..." style={inputStyle} />
            {toolsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando tools...</div>}
            {toolSections.map((section) => (
              <ToolSection key={section.id} section={section} selected={selectedToolIds} disabled={updateAgent.isPending} onToggle={toggleTool} />
            ))}
            {!toolsQuery.isLoading && toolSections.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhuma tool encontrada.</div>}
          </div>
        </div>
      )}

      {activeCapability === 'mcp' && (
        <div style={panelStyle} role="tabpanel">
          <div style={panelHeaderStyle}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>MCP</div>
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>Servidores externos habilitados para este agente</div>
            </div>
            <Chip className="lk-mono">{selectedMcpIds.size}</Chip>
          </div>
          <div style={panelContentStyle}>
            <input value={mcpSearch} onChange={(event) => setMcpSearch(event.target.value)} placeholder="Buscar MCP..." style={inputStyle} />
            {mcpsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando MCPs...</div>}
            {mcps.map((mcp) => (
              <McpItem key={mcp.id} mcp={mcp} selected={selectedMcpIds.has(mcp.id)} disabled={updateAgent.isPending} onToggle={toggleMcp} />
            ))}
            {!mcpsQuery.isLoading && mcps.length === 0 && (
              <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhum MCP encontrado. Configure em Console &gt; Configurações &gt; MCP.</div>
            )}
          </div>
        </div>
      )}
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
  const endpoint = mcp.transport === 'stdio' ? [mcp.command, ...(mcp.args ?? [])].filter(Boolean).join(' ') : (mcp.url ?? '');
  return (
    <div style={{ ...itemStyle, borderColor: selected ? 'var(--lk-accent)' : 'var(--lk-border)' }}>
      <Toggle on={selected} disabled={disabled} onChange={(checked) => onToggle(mcp.id, checked)} ariaLabel={`Alternar MCP ${mcp.name}`} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{mcp.name}</div>
          <Chip className="lk-mono">{mcp.transport}</Chip>
        </div>
        <div className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4, overflowWrap: 'anywhere' }}>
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
        <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>{section.title}</span>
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
            <div style={{ fontSize: 12.5, fontWeight: 600, overflowWrap: 'anywhere' }}>{skill.name}</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.4, overflowWrap: 'anywhere' }}>{skill.description}</div>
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
  onToggle,
}: {
  section: Section<ToolItem>;
  selected: Set<string>;
  disabled: boolean;
  onToggle: (id: string, checked: boolean) => void;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={sectionHeaderStyle}>
        <Icon name="Tool" size="sm" style={{ color: 'var(--lk-fg-3)' }} />
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--lk-fg-2)' }}>{section.title}</span>
        <Chip className="lk-mono">{section.items.length}</Chip>
      </div>
      {section.items.map((tool) => (
        <div key={tool.id} style={{ ...itemStyle, borderColor: selected.has(tool.id) ? 'var(--lk-accent)' : 'var(--lk-border)' }}>
          <Toggle on={selected.has(tool.id)} disabled={disabled} onChange={(checked) => onToggle(tool.id, checked)} ariaLabel={`Alternar tool ${tool.name}`} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="lk-mono" style={{ fontSize: 12.5, fontWeight: 600, overflowWrap: 'anywhere' }}>
              {tool.name}
            </div>
            <div className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4, overflowWrap: 'anywhere' }}>
              {tool.description}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function groupSkills(skills: SkillResponse[], groups: Array<{ id: string; name: string }>, queryRaw: string): Array<Section<SkillResponse>> {
  const query = queryRaw.trim().toLowerCase();
  const filtered = skills.filter((skill) => !query || `${skill.name} ${skill.description} ${skill.group?.name ?? ''}`.toLowerCase().includes(query));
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
    (tool) => !query || `${tool.name} ${tool.description} ${tool.group?.name ?? ''} ${tool.group?.slug ?? ''}`.toLowerCase().includes(query),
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
  return mcps.filter((mcp) => `${mcp.name} ${mcp.transport} ${mcp.command ?? ''} ${mcp.url ?? ''}`.toLowerCase().includes(query));
}
