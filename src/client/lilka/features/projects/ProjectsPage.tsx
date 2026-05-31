// @ts-nocheck
import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { WorkspaceSidebar } from '@/client/lilka/layouts/WorkspaceSidebar';
import { trpc } from '@/client/lilka/service';

const pageStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: 'var(--lk-bg)',
  overflow: 'auto',
};
const contentStyle: CSSProperties = { padding: '24px 32px', display: 'flex', flexDirection: 'column', gap: 24 };
const headerStyle: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 };
const titleStyle: CSSProperties = { fontSize: 22, fontWeight: 700, color: 'var(--lk-fg)', fontFamily: 'var(--lk-ff)' };
const subtitleStyle: CSSProperties = { fontSize: 13, color: 'var(--lk-fg-3)', marginTop: 4 };
const btnStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '8px 14px',
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-accent)',
  color: '#000',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'var(--lk-ff)',
};
const statsRowStyle: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 };
const statCardStyle: CSSProperties = {
  padding: '14px 16px',
  borderRadius: 10,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-panel)',
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
};
const statLabelStyle: CSSProperties = { fontSize: 11, color: 'var(--lk-fg-3)', fontWeight: 500 };
const statValueStyle: CSSProperties = { fontSize: 20, fontWeight: 700, color: 'var(--lk-fg)' };
const tableStyle: CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 12.5 };
const thStyle: CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  fontSize: 11,
};
const tdStyle: CSSProperties = { padding: '12px', borderBottom: '1px solid var(--lk-border)', color: 'var(--lk-fg)' };
const emptyStyle: CSSProperties = { textAlign: 'center', padding: 48, color: 'var(--lk-fg-3)', fontSize: 13 };
const sectionTitleStyle: CSSProperties = { fontSize: 15, fontWeight: 600, color: 'var(--lk-fg)' };
const progressBarBg: CSSProperties = { height: 6, borderRadius: 3, background: 'var(--lk-border)', flex: 1 };
const progressBarFill = (pct: number): CSSProperties => ({ height: '100%', borderRadius: 3, background: 'var(--lk-accent)', width: `${pct}%` });

export function ProjectsPage() {
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery();
  const projects = projectsQuery.data ?? [];
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const createProject = trpc.projectRouter.createProject.useMutation({ onSuccess: () => projectsQuery.refetch() });

  return (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'row', height: '100%' }}>
      <WorkspaceSidebar title="Projects" icon="FolderOpen" ariaLabel="Navegação Projects">
        {null}
      </WorkspaceSidebar>
      <div style={pageStyle}>
        <div style={contentStyle}>
          <div style={headerStyle}>
            <div>
              <div style={titleStyle}>Painel de Projetos</div>
              <div style={subtitleStyle}>Gerencie repositórios ativos, monitore deployments e coordene agentes.</div>
            </div>
            <button type="button" style={btnStyle} onClick={() => createProject.mutate({ name: 'Novo Projeto', description: '' })}>
              <Icon name="Plus" size="sm" /> Novo Projeto
            </button>
          </div>

          <div style={statsRowStyle}>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Total Projetos</span>
              <span style={statValueStyle}>{projects.length}</span>
            </div>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Agentes Ativos</span>
              <span style={statValueStyle}>{agentsQuery.data?.length ?? 0}</span>
            </div>
            <div style={statCardStyle}>
              <span style={statLabelStyle}>Uptime Média</span>
              <span style={statValueStyle}>99.9%</span>
            </div>
          </div>

          <div>
            <div style={sectionTitleStyle}>Repositórios Ativos</div>
          </div>

          {projects.length === 0 ? (
            <div style={emptyStyle}>Nenhum projeto encontrado. Crie um novo projeto para começar.</div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={thStyle}>Projeto</th>
                    <th style={thStyle}>Descrição</th>
                    <th style={thStyle}>Agentes</th>
                    <th style={thStyle}>Agências</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((project) => (
                    <tr key={project.id}>
                      <td style={tdStyle}>
                        <div style={{ fontWeight: 600 }}>{project.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>ID: {project.id?.slice(0, 8)}</div>
                      </td>
                      <td style={{ ...tdStyle, color: 'var(--lk-fg-2)' }}>{project.description || '—'}</td>
                      <td style={tdStyle}>{project.agents?.length ?? 0}</td>
                      <td style={tdStyle}>{project.agencies?.length ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={sectionTitleStyle}>Performance dos Agentes</div>
            {[
              { label: 'Taxa de Resolução de Bugs', pct: 92 },
              { label: 'Eficiência de Code Review', pct: 78 },
              { label: 'Uptime de Deployment', pct: 99 },
            ].map((m) => (
              <div key={m.label} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontSize: 12, color: 'var(--lk-fg-2)', minWidth: 200 }}>{m.label}</span>
                <div style={progressBarBg}>
                  <div style={progressBarFill(m.pct)} />
                </div>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)', minWidth: 36 }}>{m.pct}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
