import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { ConsoleBackButton, ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { trpc } from '@/client/lilka/service';
import type { SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';
import { SkillEditorPanel } from './SkillEditorPanel';

type SkillCategory = 'library' | 'groups' | 'project' | 'imported' | 'system';

const SKILL_CATEGORIES: ContextNavItem[] = [
  { id: 'library', label: 'Library', icon: 'Book' },
  { id: 'groups', label: 'Groups', icon: 'Layers' },
  { id: 'project', label: 'Project', icon: 'FolderOpen' },
  { id: 'imported', label: 'Imported', icon: 'Download' },
  { id: 'system', label: 'System', icon: 'Settings' },
];

function categoryTitle(category: SkillCategory): string {
  switch (category) {
    case 'groups':
      return 'Groups';
    case 'project':
      return 'Project';
    case 'imported':
      return 'Imported';
    case 'system':
      return 'System';
    default:
      return 'Library';
  }
}

function toGridItem(skill: SkillResponse): ConsoleCatalogGridItem {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    meta: skill.group?.name ?? undefined,
    icon: 'Sparkles',
    searchableText: skill.group?.name ?? '',
    badges: skill.group?.name ? <Chip>{skill.group.name}</Chip> : undefined,
  };
}

export function SkillsLayout() {
  const [category, setCategory] = useState<SkillCategory>('library');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({});
  const groupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const skills = skillsQuery.data ?? [];
  const groups = groupsQuery.data ?? [];

  const categoryCounts = useMemo(
    () =>
      ({
        library: skills.length,
        groups: groups.length,
        project: 0,
        imported: 0,
        system: 0,
      }) as Record<SkillCategory, number>,
    [skills, groups],
  );

  const categoriesWithCounts = useMemo(() => SKILL_CATEGORIES.map((c) => ({ ...c, count: categoryCounts[c.id as SkillCategory] })), [categoryCounts]);

  const filteredSkills = useMemo(() => {
    if (category === 'groups') return skills.filter((skill) => skill.groupId);
    return skills;
  }, [category, skills]);

  const gridItems = useMemo(() => filteredSkills.map(toGridItem), [filteredSkills]);
  const selected = useMemo(() => skills.find((skill) => skill.id === selectedId) ?? null, [skills, selectedId]);
  const title = categoryTitle(category);

  const openCreate = () => {
    setSelectedId(null);
    setIsCreating(true);
  };

  if (selected || isCreating) {
    return (
      <WorkspaceShell>
        <ContextNav items={categoriesWithCounts} activeId={category} onSelect={(id) => setCategory(id as SkillCategory)} ariaLabel="Categorias de Skills" />
        <ContentShell
          breadcrumbs={['Console', 'Skills', isCreating ? 'Nova skill' : (selected?.name ?? '')]}
          title={isCreating ? 'Nova skill' : (selected?.name ?? '')}
          description={isCreating ? 'Configure nome, descrição e arquivos da skill.' : (selected?.description ?? '')}
          icon="Sparkles"
          headerActions={
            <ConsoleBackButton
              onClick={() => {
                setSelectedId(null);
                setIsCreating(false);
              }}
            />
          }
        >
          <SkillEditorPanel
            skill={selected}
            groups={groups}
            isCreating={isCreating}
            onCreated={(id) => {
              setSelectedId(id);
              setIsCreating(false);
            }}
            onDeleted={() => {
              setSelectedId(null);
              setIsCreating(false);
            }}
          />
        </ContentShell>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell>
      <ContextNav items={categoriesWithCounts} activeId={category} onSelect={(id) => setCategory(id as SkillCategory)} ariaLabel="Categorias de Skills" />
      <ContentShell
        breadcrumbs={['Console', 'Skills', title]}
        title={title}
        description="Gerencie skills reutilizáveis para agentes."
        icon="Sparkles"
      >
        <ConsoleCatalogGrid
          items={gridItems}
          isLoading={skillsQuery.isLoading}
          errorMessage={skillsQuery.isError ? 'Falha ao carregar skills.' : null}
          emptyTitle="Nenhuma skill"
          emptyDescription="Crie uma skill para começar."
          searchPlaceholder="Buscar skill..."
          onItemClick={(id) => {
            setSelectedId(id);
            setIsCreating(false);
          }}
          ariaLabel="Catálogo de skills"
          toolbar={
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={openCreate}>
              Nova skill
            </Button>
          }
        />
      </ContentShell>
    </WorkspaceShell>
  );
}
