import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { EditorialListItem, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid } from '@/client/lilka/components/ui/layout';
import { SkillEditorPanel } from '@/client/lilka/features/console/views/SkillsView/SkillEditorPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

export function HarnessSkillsContent() {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('skill');
  const [creating, setCreating] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const skillsQuery = trpc.skillRouter.querySkills.useQuery(
    { metadataOnly: true, projectId, includeGlobal: false, includeReadOnly: true },
    { enabled: Boolean(projectId), staleTime: 10_000 },
  );
  const groupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const allSkills = skillsQuery.data ?? [];

  const subprojectOptions = useMemo(() => {
    const paths = new Set<string>();
    for (const skill of allSkills) {
      if (skill.scopeTier === 'subproject' && skill.subprojectPath) {
        paths.add(skill.subprojectPath);
      }
    }
    return [...paths].sort();
  }, [allSkills]);

  const skills = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allSkills.filter((skill) => {
      if (scopeFilter === 'root' && skill.scopeTier === 'subproject') return false;
      if (scopeFilter !== 'all' && scopeFilter !== 'root' && skill.subprojectPath !== scopeFilter) return false;
      if (!term) return true;
      return skill.name.toLowerCase().includes(term) || (skill.subprojectPath ?? '').toLowerCase().includes(term);
    });
  }, [allSkills, scopeFilter, search]);

  const selected = useMemo(() => allSkills.find((skill) => skill.id === selectedId) ?? null, [selectedId, allSkills]);

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('skill', id);
    else next.delete('skill');
    setParams(next, { replace: true });
    setCreating(false);
  };

  const startCreate = () => {
    select(null);
    setCreating(true);
  };

  return (
    <div className={editorialStyles.masterDetail}>
      <section className={editorialStyles.pane} aria-label={uiText('ui.project.skills.e1ee90')}>
        <div className={editorialStyles.paneHeader}>
          <div className={editorialStyles.panelTitleRow}>
            <span className={editorialStyles.paneTitle}>{uiText('ui.project.skills.e1ee90')}</span>
            <Chip className="lk-mono">{skills.length}</Chip>
          </div>
          <Button size="sm" variant="primary" onClick={startCreate}>
            <Icon name="Plus" style={{ width: 13, height: 13 }} /> {uiText('ui.new.b73f28')}
          </Button>
        </div>

        <Grid gap={8} padding={10} style={{ borderBottom: '1px solid var(--lk-border)', background: 'var(--lk-bg)' }}>
          <FormField
            placeholder={uiText('harness.skills.searchPlaceholder')}
            aria-label={uiText('harness.skills.searchLabel')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {subprojectOptions.length > 0 ? (
            <FormSelect aria-label={uiText('harness.skills.scopeFilterLabel')} value={scopeFilter} onChange={(e) => setScopeFilter(e.target.value)}>
              <option value="all">{uiText('harness.common.allScopes', { count: allSkills.length })}</option>
              <option value="root">{uiText('harness.skills.scopeRoot')}</option>
              {subprojectOptions.map((subPath) => (
                <option key={subPath} value={subPath}>
                  {uiText('harness.skills.subprojectLabel')} {subPath}
                </option>
              ))}
            </FormSelect>
          ) : null}
        </Grid>

        <div className={editorialStyles.paneBody} style={{ padding: 6, gap: 2 }}>
          {skillsQuery.isLoading ? (
            <div style={{ padding: 8 }}>
              <InlineStatus compact>{uiText('ui.loading.skills.ca8361')}</InlineStatus>
            </div>
          ) : null}
          {skillsQuery.error ? (
            <div style={{ padding: 8 }}>
              <InlineStatus compact tone="error">
                {skillsQuery.error.message}
              </InlineStatus>
            </div>
          ) : null}
          {!skillsQuery.isLoading && !skillsQuery.error && !skills.length ? (
            <EmptyState
              icon="Sparkles"
              title={search ? uiText('code.no.results.44deb7') : uiText('ui.no.project.skills.a0992e')}
              description={search ? uiText('components.adjust.your.search.70fbbd') : uiText('ui.create.one.here.or.clone.a.global.skill.fr.f63d32')}
              density="fill"
            />
          ) : null}

          {skills.map((skill) => {
            const tierTone = skill.scopeTier === 'subproject' ? 'accent' : skill.scopeTier === 'user' ? 'default' : 'ok';
            const tierLabel =
              skill.scopeTier === 'subproject' && skill.subprojectPath ? skill.subprojectPath : skill.scopeTier === 'user' ? '~/.agents' : 'Projeto';
            const metaParts = [
              `${skill.fileCount} ${uiText('ui.files.7b0bd3')}`,
              skill.installationOrigin === 'system' ? 'system' : null,
              skill.clonedFrom ? 'cloned' : null,
            ].filter(Boolean);

            return (
              <EditorialListItem
                key={skill.id}
                active={selectedId === skill.id}
                title={skill.name}
                meta={metaParts.join(' · ')}
                right={<Chip tone={tierTone}>{tierLabel}</Chip>}
                onClick={() => select(skill.id)}
              />
            );
          })}
        </div>
      </section>

      <section className={editorialStyles.pane}>
        {selected || creating ? (
          <div className={editorialStyles.paneBody} style={{ padding: 16 }}>
            <SkillEditorPanel
              skill={selected}
              groups={groupsQuery.data ?? []}
              isCreating={creating}
              projectId={projectId}
              onCreated={select}
              onDeleted={() => select(null)}
            />
          </div>
        ) : (
          <EmptyState
            icon="Sparkles"
            density="fill"
            title={uiText('ui.select.a.skill.5fd265')}
            description={uiText('ui.inspect.its.files.edit.the.package.or.crea.0c60b4')}
            actions={[{ label: uiText('ui.new.b73f28'), variant: 'primary', onClick: startCreate }]}
          />
        )}
      </section>
    </div>
  );
}
