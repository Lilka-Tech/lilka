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
import { effectiveSkillGroup } from './skill-groups';

type SkillCategory = 'library' | 'groups';
const SKILL_CATEGORIES: ContextNavItem[] = [
  { id: 'library', label: 'Biblioteca', icon: 'Book' },
  { id: 'groups', label: 'Grupos', icon: 'Layers' },
];
const categoryTitle = (category: SkillCategory) => (category === 'groups' ? 'Grupos' : 'Biblioteca');

function toGridItem(skill: SkillResponse): ConsoleCatalogGridItem {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    meta: effectiveSkillGroup(skill).name,
    icon: 'Sparkles',
    searchableText: effectiveSkillGroup(skill).name,
    badges: <Chip>{effectiveSkillGroup(skill).name}</Chip>,
  };
}

export function SkillsLayout() {
  const [category, setCategory] = useState<SkillCategory>('library');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [groupFilter, setGroupFilter] = useState<string | null>(null);
  const [newGroup, setNewGroup] = useState('');
  const utils = trpc.useUtils();
  const createGroup = trpc.skillGroupRouter.createSkillGroup.useMutation({
    onSuccess: () => {
      setNewGroup('');
      void utils.skillGroupRouter.querySkillGroups.invalidate();
    },
  });

  const skillsQuery = trpc.skillRouter.querySkills.useQuery({});
  const groupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const skills = skillsQuery.data ?? [];
  const groups = groupsQuery.data ?? [];

  const categoryCounts = useMemo(
    () =>
      ({
        library: skills.length,
        groups: new Set([...skills.map((skill) => effectiveSkillGroup(skill).id), ...groups.map((group) => `custom:${group.id}`)]).size,
      }) as Record<SkillCategory, number>,
    [skills, groups],
  );

  const categoriesWithCounts = useMemo(() => SKILL_CATEGORIES.map((c) => ({ ...c, count: categoryCounts[c.id as SkillCategory] })), [categoryCounts]);

  const filteredSkills = useMemo(() => {
    if (category === 'groups' && groupFilter) return skills.filter((skill) => effectiveSkillGroup(skill).id === groupFilter);
    return skills;
  }, [category, skills, groupFilter]);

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
      <ContentShell breadcrumbs={['Console', 'Skills', title]} title={title} description="Gerencie skills reutilizáveis para agentes." icon="Sparkles">
        {category === 'groups' && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <Button onClick={() => setGroupFilter(null)}>Todos</Button>
            {[
              ...new Map([
                ...skills.map((skill) => {
                  const group = effectiveSkillGroup(skill);
                  return [group.id, group] as const;
                }),
                ...groups.map((group) => [`custom:${group.id}`, { id: `custom:${group.id}`, name: group.name }] as const),
              ]).values(),
            ].map((group) => (
              <Button key={group.id} variant={groupFilter === group.id ? 'primary' : 'ghost'} onClick={() => setGroupFilter(group.id)}>
                {group.name} · {skills.filter((skill) => effectiveSkillGroup(skill).id === group.id).length}
              </Button>
            ))}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (newGroup.trim()) createGroup.mutate({ name: newGroup.trim() });
              }}
            >
              <input aria-label="Nome do novo grupo" value={newGroup} onChange={(event) => setNewGroup(event.target.value)} />
              <Button type="submit" disabled={!newGroup.trim() || createGroup.isPending}>
                Criar grupo
              </Button>
              {createGroup.error && <span role="alert">{createGroup.error.message}</span>}
            </form>
          </div>
        )}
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
