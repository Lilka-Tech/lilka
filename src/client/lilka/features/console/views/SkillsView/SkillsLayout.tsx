import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import {
  ConsoleBackButton,
  ConsoleCatalogGrid,
  type ConsoleCatalogGridItem,
  type ConsoleCatalogGridSection,
} from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { consoleCatalogTypeBadgeStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { SkillResponse } from '@/server/lilka/skills/inbound/dtos/skill.dto';
import { SkillEditorPanel } from './SkillEditorPanel';
import { effectiveSkillGroup } from './skill-groups';

function toGridItem(skill: SkillResponse): ConsoleCatalogGridItem {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    meta: effectiveSkillGroup(skill).name,
    icon: 'Sparkles',
    searchableText: `${skill.name} ${skill.description ?? ''} ${effectiveSkillGroup(skill).name}`,
    badges: <span style={consoleCatalogTypeBadgeStyle}>{effectiveSkillGroup(skill).name}</span>,
  };
}

export function SkillsLayout() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newGroup, setNewGroup] = useState('');
  const [showGroupForm, setShowGroupForm] = useState(false);
  const utils = trpc.useUtils();
  const [catalogSearch, setCatalogSearch] = useState('');
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const createGroup = trpc.skillGroupRouter.createSkillGroup.useMutation({
    onSuccess: () => {
      setNewGroup('');
      setShowGroupForm(false);
      void utils.skillGroupRouter.querySkillGroups.invalidate();
    },
  });

  const skillsQuery = trpc.skillRouter.querySkillCatalog.useQuery(
    { cursor: cursors.at(-1), limit: 100, search: catalogSearch || undefined },
    { gcTime: 0 },
  );
  const groupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const skills = skillsQuery.data?.items ?? [];
  const groups = groupsQuery.data ?? [];

  const selected = useMemo(() => skills.find((skill) => skill.id === selectedId) ?? null, [skills, selectedId]);

  // Group skills by their effective group. Skills with a group show under their
  // group's section; skills without a group fall into the group returned by
  // effectiveSkillGroup ("No group"). Empty custom groups still get a section so
  // they remain visible after creation.
  const sections = useMemo(() => {
    const groupOrder: string[] = [];
    const buckets = new Map<string, { name: string; items: ConsoleCatalogGridItem[] }>();

    const ensureBucket = (id: string, name: string) => {
      let bucket = buckets.get(id);
      if (!bucket) {
        bucket = { name, items: [] };
        buckets.set(id, bucket);
        groupOrder.push(id);
      }
      return bucket;
    };

    // Seed custom groups first so newly created (empty) groups are visible.
    for (const group of groups) ensureBucket(`custom:${group.id}`, group.name);

    for (const skill of skills) {
      const group = effectiveSkillGroup(skill);
      ensureBucket(group.id, group.name).items.push(toGridItem(skill));
    }

    return groupOrder
      .map((id) => {
        const bucket = buckets.get(id);
        if (!bucket) return null;
        return { title: `${bucket.name} · ${bucket.items.length}`, items: bucket.items };
      })
      .filter((section): section is ConsoleCatalogGridSection => section !== null);
  }, [skills, groups]);

  const openCreate = () => {
    setSelectedId(null);
    setIsCreating(true);
  };

  const submitGroup = () => {
    if (newGroup.trim()) createGroup.mutate({ name: newGroup.trim() });
  };

  if (selected || isCreating) {
    return (
      <WorkspaceShell>
        <ContentShell
          breadcrumbs={['Console', 'Skills', isCreating ? uiText('console.new.skill.ea235e') : (selected?.name ?? '')]}
          title={isCreating ? uiText('console.new.skill.ea235e') : (selected?.name ?? '')}
          description={isCreating ? uiText('console.configure.the.skill.s.name.description.and.files.3e2583') : (selected?.description ?? '')}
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
      <ContentShell
        breadcrumbs={['Console', 'Skills', uiText('components.library.497ac5')]}
        title={uiText('components.library.497ac5')}
        description={uiText('console.manage.reusable.agent.skills.124203')}
        icon="Sparkles"
      >
        {showGroupForm && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submitGroup();
            }}
            style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}
          >
            <input
              aria-label={uiText('console.new.group.name.46e1d7')}
              placeholder={uiText('console.new.group.name.46e1d7')}
              value={newGroup}
              onChange={(event) => setNewGroup(event.target.value)}
              style={{ ...inputStyle, flex: '1 1 200px' }}
            />
            <Button type="submit" variant="primary" size="sm" disabled={!newGroup.trim() || createGroup.isPending}>
              {uiText('console.create.group.9a10c9')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowGroupForm(false);
                setNewGroup('');
              }}
            >
              {uiText('components.discard.63a77c')}
            </Button>
            {createGroup.error && (
              <InlineStatus tone="error" role="alert" compact>
                {createGroup.error.message}
              </InlineStatus>
            )}
          </form>
        )}
        <div style={{ display: 'flex', gap: 8 }}>
          <Button
            variant="ghost"
            disabled={cursors.length === 1 || skillsQuery.isFetching}
            onClick={() => setCursors((values) => values.slice(0, -1))}
          >
            {uiText('performance.catalog.previous.page')}
          </Button>
          <Button
            variant="ghost"
            disabled={!skillsQuery.data?.nextCursor || skillsQuery.isFetching}
            onClick={() => {
              const next = skillsQuery.data?.nextCursor;
              if (next) setCursors((values) => [...values, next]);
            }}
          >
            {uiText('performance.catalog.next.page')}
          </Button>
        </div>
        <ConsoleCatalogGrid
          sections={sections}
          isLoading={skillsQuery.isLoading}
          errorMessage={skillsQuery.isError ? uiText('console.failed.to.load.skills.42f3c8') : null}
          emptyTitle={uiText('console.no.skills.74747e')}
          emptyDescription={uiText('console.create.a.skill.to.get.started.be0ac6')}
          searchPlaceholder={uiText('console.search.skills.05e50f')}
          searchValue={catalogSearch}
          onSearchChange={(value) => {
            setCatalogSearch(value);
            setCursors([null]);
          }}
          onItemClick={(id) => {
            setSelectedId(id);
            setIsCreating(false);
          }}
          selectedId={selectedId}
          ariaLabel={uiText('console.skill.catalog.34dba1')}
          toolbar={
            <>
              <Button variant="ghost" size="sm" leftIcon={<Icon name="Layers" size="sm" />} onClick={() => setShowGroupForm((current) => !current)}>
                {uiText('console.create.group.9a10c9')}
              </Button>
              <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={openCreate}>
                {uiText('console.new.skill.ea235e')}
              </Button>
            </>
          }
        />
      </ContentShell>
    </WorkspaceShell>
  );
}
