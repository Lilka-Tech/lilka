import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import frame from '@/client/lilka/features/console/consolePageFrame.module.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './KnowledgeLayout.module.css';

type LabSummary = {
  id: string;
  name: string;
  description?: string | null;
  projectId: string;
  sourceCount: number;
  artifactCount: number;
  status: string;
};

/** Console catalog listing for Knowledge Labs. Project harness uses HarnessKnowledgeContent. */
export function KnowledgeLayout({ readOnly = false }: { projectId?: string; readOnly?: boolean } = {}) {
  const navigate = useNavigate();
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects = projectsQuery.data ?? [];
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const projectId = selectedProjectId ?? projects[0]?.id ?? null;

  const labsQuery = trpc.knowledgeLabsRouter.queryLabs.useQuery({ projectId: projectId as never }, { enabled: Boolean(projectId) });

  const labs = useMemo(() => (labsQuery.data ?? []) as LabSummary[], [labsQuery.data]);
  const totalSources = useMemo(() => labs.reduce((acc, lab) => acc + lab.sourceCount, 0), [labs]);
  const totalArtifacts = useMemo(() => labs.reduce((acc, lab) => acc + lab.artifactCount, 0), [labs]);

  const openInProject = useCallback((lab: LabSummary) => navigate(`/projects/${lab.projectId}/harness/resources/knowledge`), [navigate]);

  if (!readOnly) {
    return null;
  }

  const gridItems: ConsoleCatalogGridItem[] = labs.map((lab) => ({
    id: lab.id,
    name: lab.name,
    description: lab.description ?? undefined,
    meta: uiText('console.sources.artifacts.3c2933', { value0: lab.sourceCount, value1: lab.artifactCount }),
    icon: 'Sparkles',
    searchableText: `${lab.name} ${lab.description ?? ''}`,
    badges: (
      <Chip tone={lab.status === 'active' ? 'ok' : 'default'}>
        {lab.status === 'active' ? uiText('components.active.8263fd') : uiText('components.archived.8d036b')}
      </Chip>
    ),
    footer: (
      <Button variant="primary" size="sm" onClick={() => openInProject(lab)}>
        {uiText('console.open.in.project.c56e97')}
      </Button>
    ),
  }));

  return (
    <WorkspaceShell>
      <ContentShell
        breadcrumbs={['Console', 'Knowledge']}
        title="Knowledge"
        description={uiText('console.manage.your.knowledge.labs.e57fea')}
        icon="Sparkles"
        constrainWidth={false}
      >
        <div className={frame.page}>
          <section className={frame.kpiGrid3} aria-label="Knowledge">
            <div className={frame.kpiCard}>
              <div className={frame.kpiLabelRow}>
                <span className={frame.kpiLabel}>{uiText('console.knowledge.kpi.labs')}</span>
              </div>
              <span className={frame.kpiValue}>{labs.length}</span>
            </div>
            <div className={frame.kpiCard}>
              <div className={frame.kpiLabelRow}>
                <span className={frame.kpiLabel}>{uiText('console.knowledge.kpi.sources')}</span>
              </div>
              <span className={frame.kpiValue}>{totalSources}</span>
            </div>
            <div className={frame.kpiCard}>
              <div className={frame.kpiLabelRow}>
                <span className={frame.kpiLabel}>{uiText('console.knowledge.kpi.artifacts')}</span>
              </div>
              <span className={frame.kpiValue}>{totalArtifacts}</span>
            </div>
          </section>

          <ConsoleCatalogGrid
            items={gridItems}
            isLoading={labsQuery.isLoading}
            errorMessage={labsQuery.isError ? uiText('console.failed.to.load.knowledge.labs.fa8dda') : null}
            emptyTitle={uiText('console.no.knowledge.labs.ed5c9f')}
            emptyDescription={uiText('console.select.a.knowledge.lab.to.inspect.it.and.open.9bdb40')}
            searchPlaceholder={uiText('console.search.knowledge.labs.449b78')}
            ariaLabel={uiText('components.knowledge.labs.title.7f3a21')}
            toolbar={
              <select
                className={`lk-select ${styles.projectSelect}`}
                aria-label={uiText('console.knowledge.lab.project.203790')}
                value={projectId ?? ''}
                onChange={(event) => {
                  setSelectedProjectId(event.target.value);
                }}
              >
                {!projects.length ? <option value="">{uiText('console.no.projects.available.16a002')}</option> : null}
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            }
          />
        </div>
      </ContentShell>
    </WorkspaceShell>
  );
}
