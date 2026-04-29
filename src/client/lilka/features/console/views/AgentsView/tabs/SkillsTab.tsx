import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { trpc } from '@/client/lilka/service';
import type { AgentResponse } from '@/server/lilka/agents/inbound/response-dtos/agent.response-dto';
import type { SkillResponse } from '@/server/lilka/skills/inbound/response-dtos/skill.response-dto';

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

type Section<T> = {
  id: string;
  title: string;
  items: T[];
};

const rootStyle: CSSProperties = {
  height: '100%',
  overflow: 'auto',
  padding: 20,
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
  gap: 14,
};

const panelStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
  boxShadow: 'var(--lk-sh-1)',
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
};

const panelHeaderStyle: CSSProperties = {
  padding: '12px 16px',
  borderBottom: '1px solid var(--lk-divider)',
  display: 'flex',
  alignItems: 'center',
  gap: 10,
};

const sectionHeaderStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '10px 2px 2px',
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  padding: 12,
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
};

export function SkillsTab({ agent, onOpenSkills }: SkillsTabProps) {
  const utils = trpc.useUtils();
  const [showInvalid, setShowInvalid] = useState(false);
  const [skillSearch, setSkillSearch] = useState('');
  const [toolSearch, setToolSearch] = useState('');

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({ includeInvalid: showInvalid });
  const skillGroupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const toolsQuery = trpc.toolRouter.queryTools.useQuery();
  const toolGroupsQuery = trpc.toolGroupRouter.queryToolGroups.useQuery();
  const updateAgent = trpc.agentRouter.updateAgent.useMutation({
    onSuccess: () => {
      void utils.agentRouter.queryAgents.invalidate();
      void utils.agentRouter.queryAgentById.invalidate({ id: agent.id });
    },
  });

  const selectedSkillIds = useMemo(() => new Set((agent.skills ?? []).map((skill) => skill.id)), [agent.skills]);
  const selectedToolIds = useMemo(() => new Set((agent.toolPermissions ?? []).map((permission) => permission.toolId)), [agent.toolPermissions]);
  const skillSections = useMemo(
    () => groupSkills(skillsQuery.data ?? [], skillGroupsQuery.data ?? [], skillSearch),
    [skillGroupsQuery.data, skillSearch, skillsQuery.data],
  );
  const toolSections = useMemo(
    () => groupTools((toolsQuery.data ?? []) as ToolItem[], (toolGroupsQuery.data ?? []) as Array<{ id: string; name: string; slug: string }>, toolSearch),
    [toolGroupsQuery.data, toolSearch, toolsQuery.data],
  );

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

  return (
    <div style={rootStyle}>
      <div style={panelStyle}>
        <div style={panelHeaderStyle}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Skills</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>Agrupadas e vinculadas a este agente</div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--lk-fg-3)', whiteSpace: 'nowrap' }}>
            <input type="checkbox" checked={showInvalid} onChange={(event) => setShowInvalid(event.target.checked)} />
            Inválidas
          </label>
          {onOpenSkills && (
            <Button size="sm" leftIcon={<Icon name="Sparkles" size="sm" />} onClick={onOpenSkills}>
              Catálogo
            </Button>
          )}
        </div>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
          <input value={skillSearch} onChange={(event) => setSkillSearch(event.target.value)} placeholder="Buscar skill..." style={inputStyle} />
          {skillsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando skills...</div>}
          {skillSections.map((section) => (
            <SkillSection key={section.id} section={section} selected={selectedSkillIds} disabled={updateAgent.isPending} onToggle={toggleSkill} />
          ))}
          {!skillsQuery.isLoading && skillSections.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhuma skill encontrada.</div>}
        </div>
      </div>

      <div style={panelStyle}>
        <div style={panelHeaderStyle}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Tools</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2 }}>Function calls liberadas por grupo</div>
          </div>
          <Chip className="lk-mono">{selectedToolIds.size}</Chip>
        </div>
        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10, overflow: 'auto' }}>
          <input value={toolSearch} onChange={(event) => setToolSearch(event.target.value)} placeholder="Buscar tool..." style={inputStyle} />
          {toolsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Carregando tools...</div>}
          {toolSections.map((section) => (
            <ToolSection key={section.id} section={section} selected={selectedToolIds} disabled={updateAgent.isPending} onToggle={toggleTool} />
          ))}
          {!toolsQuery.isLoading && toolSections.length === 0 && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>Nenhuma tool encontrada.</div>}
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
        <label key={skill.id} style={{ ...itemStyle, borderColor: selected.has(skill.id) ? 'var(--lk-accent)' : 'var(--lk-border)' }}>
          <input
            type="checkbox"
            checked={selected.has(skill.id)}
            disabled={disabled}
            onChange={(event) => onToggle(skill.id, event.target.checked)}
            style={{ marginTop: 2 }}
          />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{skill.name}</div>
            <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}>{skill.description}</div>
          </div>
        </label>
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
        <label key={tool.id} style={{ ...itemStyle, borderColor: selected.has(tool.id) ? 'var(--lk-accent)' : 'var(--lk-border)' }}>
          <input
            type="checkbox"
            checked={selected.has(tool.id)}
            disabled={disabled}
            onChange={(event) => onToggle(tool.id, event.target.checked)}
            style={{ marginTop: 2 }}
          />
          <div style={{ minWidth: 0 }}>
            <div className="lk-mono" style={{ fontSize: 12.5, fontWeight: 600 }}>
              {tool.name}
            </div>
            <div className="lk-mono" style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.4 }}>
              {tool.description}
            </div>
          </div>
        </label>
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
