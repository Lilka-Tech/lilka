import { useMemo, useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import type { SkillGroupResponse, SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';
import { SkillEditorPanel } from './SkillEditorPanel';

type SkillCategory = 'library' | 'groups' | 'project' | 'imported' | 'system';

const SKILL_CATEGORIES: ContextNavItem[] = [
  { id: 'library', label: 'Library', icon: 'Book' },
  { id: 'groups', label: 'Groups', icon: 'Layers' },
  { id: 'project', label: 'Project', icon: 'FolderOpen' },
  { id: 'imported', label: 'Imported', icon: 'Download' },
  { id: 'system', label: 'System', icon: 'Settings' },
];

export function SkillsLayout() {
  const [category, setCategory] = useState<SkillCategory>('library');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({});
  const groupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const skills = skillsQuery.data ?? [];
  const groups = groupsQuery.data ?? [];

  const categoryCounts = useMemo(() => {
    return {
      library: skills.length,
      groups: groups.length,
      project: 0,
      imported: 0,
      system: 0,
    } as Record<SkillCategory, number>;
  }, [skills, groups]);

  const categoriesWithCounts = useMemo(() => SKILL_CATEGORIES.map((c) => ({ ...c, count: categoryCounts[c.id as SkillCategory] })), [categoryCounts]);

  return (
    <WorkspaceShell>
      <ContextNav items={categoriesWithCounts} activeId={category} onSelect={(id) => setCategory(id as SkillCategory)} ariaLabel="Categorias de Skills" />
      <SkillsExplorer
        skills={skills}
        category={category}
        selectedId={selectedId}
        isLoading={skillsQuery.isLoading}
        isError={skillsQuery.isError}
        onSelect={(id) => {
          setSelectedId(id);
          setIsCreating(false);
        }}
        onCreate={() => {
          setSelectedId(null);
          setIsCreating(true);
        }}
      />
      <SkillsContentArea
        skills={skills}
        groups={groups}
        selectedId={selectedId}
        isCreating={isCreating}
        onCreated={(id) => {
          setSelectedId(id);
          setIsCreating(false);
        }}
        onDeleted={() => {
          setSelectedId(null);
          setIsCreating(false);
        }}
        onCreate={() => {
          setSelectedId(null);
          setIsCreating(true);
        }}
      />
    </WorkspaceShell>
  );
}

// --- Explorer ---

interface SkillsExplorerProps {
  skills: SkillResponse[];
  category: SkillCategory;
  selectedId: string | null;
  isLoading: boolean;
  isError: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

function SkillsExplorer({ skills, category, selectedId, isLoading, isError, onSelect, onCreate }: SkillsExplorerProps) {
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    let list = skills;

    // Filter by category
    if (category === 'groups') {
      // In groups mode, show skills that have a group assigned
      list = skills.filter((s) => s.groupId);
    }
    // 'library' shows all; project/imported/system are placeholders for future origin support

    if (!search.trim()) return list;
    const term = search.toLowerCase();
    return list.filter(
      (s) => s.name.toLowerCase().includes(term) || s.description.toLowerCase().includes(term) || (s.group?.name ?? '').toLowerCase().includes(term),
    );
  }, [skills, category, search]);

  return (
    <ResourceExplorer
      title="Skills"
      icon="Sparkles"
      count={filtered.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar skill..."
      onCreateClick={onCreate}
      createLabel="Nova skill"
    >
      {isLoading && (
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando...
          </InlineStatus>
        </div>
      )}
      {isError && <EmptyState icon="X" title="Erro" description="Falha ao carregar skills." density="panel" tone="error" />}
      {!isLoading &&
        !isError &&
        filtered.map((skill) => (
          <ResourceListItem
            key={skill.id}
            id={skill.id}
            name={skill.name}
            description={skill.description}
            isActive={skill.id === selectedId}
            onSelect={onSelect}
            icon="Sparkles"
            badges={[skill.group?.name ?? ''].filter(Boolean)}
          />
        ))}
      {!isLoading && !isError && filtered.length === 0 && (
        <EmptyState
          icon="Sparkles"
          title={search ? 'Nenhum resultado' : 'Nenhuma skill'}
          description={search ? 'Ajuste a busca.' : 'Crie uma skill para começar.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

// --- Content Area ---

interface SkillsContentAreaProps {
  skills: SkillResponse[];
  groups: SkillGroupResponse[];
  selectedId: string | null;
  isCreating: boolean;
  onCreated: (id: string) => void;
  onDeleted: () => void;
  onCreate: () => void;
}

function SkillsContentArea({ skills, groups, selectedId, isCreating, onCreated, onDeleted, onCreate }: SkillsContentAreaProps) {
  const selected = useMemo(() => skills.find((s) => s.id === selectedId) ?? null, [skills, selectedId]);

  if (!selected && !isCreating) {
    return (
      <ContentShell breadcrumbs={['Console', 'Skills']} title="Skills" description="Gerencie skills reutilizáveis para agentes." icon="Sparkles">
        <EmptyState
          icon="Sparkles"
          title="Nenhuma skill selecionada"
          description="Selecione uma skill na lista ou crie uma nova para editar instruções, arquivos e permissões."
          density="fill"
          actions={[{ label: 'Nova skill', variant: 'primary', onClick: onCreate }]}
        />
      </ContentShell>
    );
  }

  return (
    <ContentShell
      breadcrumbs={['Console', 'Skills', isCreating ? 'Nova skill' : (selected?.name ?? '')]}
      title={isCreating ? 'Nova skill' : (selected?.name ?? '')}
      description={isCreating ? 'Configure nome, descrição e arquivos da skill.' : (selected?.description ?? '')}
      icon="Sparkles"
    >
      <SkillEditorPanel skill={selected} groups={groups} isCreating={isCreating} onCreated={onCreated} onDeleted={onDeleted} />
    </ContentShell>
  );
}
