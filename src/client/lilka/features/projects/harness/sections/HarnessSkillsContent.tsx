import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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
  const skillsQuery = trpc.skillRouter.querySkills.useQuery(
    { metadataOnly: true, projectId, includeGlobal: false, includeReadOnly: true },
    { enabled: Boolean(projectId), staleTime: 10_000 },
  );
  const groupsQuery = trpc.skillGroupRouter.querySkillGroups.useQuery();
  const skills = skillsQuery.data ?? [];
  const selected = useMemo(() => skills.find((skill) => skill.id === selectedId) ?? null, [selectedId, skills]);

  const select = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('skill', id);
    else next.delete('skill');
    setParams(next, { replace: true });
    setCreating(false);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, .75fr) minmax(420px, 1.7fr)', gap: 12, minHeight: 0 }}>
      <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', padding: 12, overflow: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 13 }}>{uiText('ui.project.skills.e1ee90')}</h2>
            <p style={{ margin: '3px 0 0', color: 'var(--lk-fg-3)', fontSize: 11.5 }}>{uiText('ui.independent.skill.packages.owned.by.this.p.8d0dda')}</p>
          </div>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              select(null);
              setCreating(true);
            }}
          >
            {uiText('ui.new.b73f28')}
          </Button>
        </div>
        {skillsQuery.isLoading ? <InlineStatus compact>{uiText('ui.loading.skills.ca8361')}</InlineStatus> : null}
        {skillsQuery.error ? (
          <InlineStatus compact tone="error">
            {skillsQuery.error.message}
          </InlineStatus>
        ) : null}
        {!skillsQuery.isLoading && !skills.length ? (
          <EmptyState
            icon="Sparkles"
            title={uiText('ui.no.project.skills.a0992e')}
            description={uiText('ui.create.one.here.or.clone.a.global.skill.fr.f63d32')}
          />
        ) : null}
        <div style={{ display: 'grid', gap: 6 }}>
          {skills.map((skill) => (
            <button
              key={skill.id}
              type="button"
              onClick={() => select(skill.id)}
              style={{
                border: selectedId === skill.id ? '1px solid var(--lk-accent)' : '1px solid var(--lk-border)',
                borderRadius: 7,
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg)',
                padding: '9px 10px',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <strong>{skill.name}</strong>
              <div style={{ color: 'var(--lk-fg-3)', fontSize: 11, marginTop: 3 }}>
                {skill.fileCount} {uiText('ui.files.7b0bd3')}
                {skill.clonedFrom ? ' · cloned' : ''}
              </div>
            </button>
          ))}
        </div>
      </section>
      <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', padding: 14, overflow: 'auto' }}>
        {selected || creating ? (
          <SkillEditorPanel
            skill={selected}
            groups={groupsQuery.data ?? []}
            isCreating={creating}
            projectId={projectId}
            onCreated={select}
            onDeleted={() => select(null)}
          />
        ) : (
          <EmptyState icon="Sparkles" title={uiText('ui.select.a.skill.5fd265')} description={uiText('ui.inspect.its.files.edit.the.package.or.crea.0c60b4')} />
        )}
      </section>
    </div>
  );
}
