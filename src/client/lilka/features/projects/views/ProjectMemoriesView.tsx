import type { CSSProperties } from 'react';
import { MemoryExplainerCard } from '@/client/lilka/features/memories/components/MemoryExplainerCard';
import { MemoryInjectionPreview } from '@/client/lilka/features/memories/components/MemoryInjectionPreview';
import { MemoryScopeDetail } from '@/client/lilka/features/memories/components/MemoryScopePanel';
import { memoryScrollStyle } from '@/client/lilka/features/memories/memoryUiShared';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import { useActiveProject } from '../contexts/ActiveProjectContext';

const headerStyle: CSSProperties = {
  padding: '16px 16px 0',
};

const titleStyle: CSSProperties = {
  fontSize: 15,
  fontWeight: 700,
  color: 'var(--lk-fg)',
};

const subtitleStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  marginTop: 4,
  lineHeight: 1.45,
};

export function ProjectMemoriesView() {
  const { projectId, project } = useActiveProject();

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={headerStyle}>
        <div style={titleStyle}>Memórias do projeto</div>
        <div style={subtitleStyle}>
          Contexto persistente de <strong>{project?.name ?? 'projeto'}</strong>. Injetado automaticamente no chat e nas tarefas deste workspace, junto com a
          memória global do usuário.
        </div>
      </div>
      <div style={memoryScrollStyle}>
        <MemoryExplainerCard compact focus="project" />
        <MemoryInjectionPreview projectId={projectId} title="O que os agentes recebem neste projeto" />
        <MemoryScopeDetail scopeType={MemoryScopeType.PROJECT} scopeId={projectId} ready showInjectionPreview={false} />
      </div>
    </div>
  );
}
