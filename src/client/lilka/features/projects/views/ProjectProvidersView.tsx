import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../contexts/ActiveProjectContext';

const containerStyle: CSSProperties = { padding: 24, maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 24 };
const sectionTitle: CSSProperties = { fontSize: 14, fontWeight: 600, marginBottom: 8 };
const listStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 };
const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '8px 12px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-bg-2)',
};
const badgeStyle: CSSProperties = {
  fontSize: 10,
  padding: '2px 6px',
  borderRadius: 4,
  background: 'var(--lk-warning-bg, #fef3c7)',
  color: 'var(--lk-warning-fg, #92400e)',
};
const emptyStyle: CSSProperties = { color: 'var(--lk-fg-3)', fontSize: 12, padding: 8 };

export function ProjectProvidersView() {
  const { projectId } = useActiveProject();

  const providersQuery = trpc.projectRouter.queryProjectProviders.useQuery({ id: projectId }, { enabled: Boolean(projectId) });
  const mcpsQuery = trpc.projectRouter.queryProjectMcps.useQuery({ id: projectId }, { enabled: Boolean(projectId) });

  const providers = providersQuery.data ?? [];
  const mcps = mcpsQuery.data ?? [];

  return (
    <div style={containerStyle}>
      <div>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Recursos do Projeto</h2>
        <p style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>Providers, modelos e MCPs compartilhados neste projeto.</p>
      </div>

      <section>
        <div style={sectionTitle}>Providers</div>
        <div style={listStyle}>
          {providers.length === 0 && <div style={emptyStyle}>Nenhum provider — vincule agentes com modelo.</div>}
          {providers.map((p) => (
            <div key={p.id} style={itemStyle}>
              <Icon name="Sparkles" size="sm" />
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: 13 }}>{p.name}</span>
                <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginLeft: 8 }}>{p.baseUrl}</span>
              </div>
              {p.needsApiKey && <span style={badgeStyle}>API key pendente</span>}
            </div>
          ))}
        </div>
      </section>

      <section>
        <div style={sectionTitle}>MCPs</div>
        <div style={listStyle}>
          {mcps.length === 0 && <div style={emptyStyle}>Nenhum MCP configurado.</div>}
          {mcps.map((m) => (
            <div key={m.id} style={itemStyle}>
              <Icon name="Terminal" size="sm" />
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: 13 }}>{m.name}</span>
                <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginLeft: 8 }}>{m.transport}</span>
              </div>
              {m.needsEnvSetup && <span style={badgeStyle}>Env pendente</span>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
