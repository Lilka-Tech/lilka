import type { CSSProperties } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { memoryCardStyle, memoryLabelStyle, memorySectionTitleStyle } from '../memoryUiShared';

const previewStyle: CSSProperties = {
  marginTop: 10,
  padding: 12,
  borderRadius: 8,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg)',
  fontSize: 11.5,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg-2)',
  whiteSpace: 'pre-wrap',
  lineHeight: 1.45,
  maxHeight: 280,
  overflowY: 'auto',
};

type MemoryInjectionPreviewProps = {
  projectId?: string | null;
  agencyId?: string | null;
  agentId?: string | null;
  title?: string;
};

export function MemoryInjectionPreview({ projectId, agencyId, agentId, title = 'Prévia do que os agentes recebem' }: MemoryInjectionPreviewProps) {
  const [expanded, setExpanded] = useState(false);
  const contextQuery = trpc.memoryRouter.buildMemoryContext.useQuery(
    {
      projectId: projectId ?? null,
      agencyId: agencyId ?? null,
      agentId: agentId ?? null,
      query: '',
    },
    { enabled: expanded, staleTime: 30_000 },
  );

  const context = contextQuery.data?.context?.trim() ?? '';

  return (
    <div style={memoryCardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 180px', minWidth: 0 }}>
          <div style={memorySectionTitleStyle}>{title}</div>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 4 }}>
            Texto injetado no system prompt quando estes escopos participam da execução.
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Ocultar' : 'Ver prévia'}
        </Button>
      </div>

      {expanded && contextQuery.isLoading && <InlineStatus compact>Montando contexto de memória…</InlineStatus>}
      {expanded && contextQuery.isError && <InlineStatus tone="error">Não foi possível montar a prévia.</InlineStatus>}
      {expanded && !contextQuery.isLoading && !contextQuery.isError && !context && (
        <InlineStatus compact style={{ marginTop: 10 }}>
          Nenhuma memória ativa para injetar neste contexto.
        </InlineStatus>
      )}
      {expanded && context && (
        <>
          <div style={memoryLabelStyle}>Addendum MemPalace</div>
          <pre style={previewStyle}>{context}</pre>
        </>
      )}
    </div>
  );
}
