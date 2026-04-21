import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type CSSProperties, type KeyboardEvent, useCallback, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { useDebouncedCallback } from '@/client/lilka/hooks';
import { trpc } from '@/client/lilka/service';

const asideStyle: CSSProperties = {
  width: 320,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
};

const headerStyle: CSSProperties = {
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
  letterSpacing: 0.6,
};

const inputStyle: CSSProperties = {
  width: '100%',
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  padding: '6px 10px',
  fontSize: 12,
  fontFamily: 'var(--lk-ff-mono)',
  color: 'var(--lk-fg)',
  outline: 'none',
};

/**
 * CodeSearchPanel — debounced grep across the current project via
 * `filesystemRouter.searchFiles`. Results group by file with a click handler
 * intentionally omitted today (Monaco integration tracked separately); we
 * surface file:line inline so users can hop through the terminal or their
 * own navigation.
 */
export function CodeSearchPanel() {
  const { projectRoot } = useProject();
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const searchQuery = trpc.filesystemRouter.searchFiles.useQuery(
    { path: projectRoot ?? '', query: activeQuery },
    {
      enabled: !!projectRoot && activeQuery.trim().length >= 2,
      retry: false,
    },
  );

  const runSearch = useDebouncedCallback((q: string) => {
    setActiveQuery(q.trim());
  }, 300);

  const onChange = useCallback(
    (value: string) => {
      setQuery(value);
      runSearch(value);
    },
    [runSearch],
  );

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      setActiveQuery(e.currentTarget.value.trim());
    }
  }, []);

  const grouped = useMemo(() => {
    const data = searchQuery.data ?? [];
    const byFile = new Map<string, Array<{ line: number; content: string }>>();
    for (const r of data) {
      const arr = byFile.get(r.filePath) ?? [];
      arr.push({ line: r.line, content: r.content });
      byFile.set(r.filePath, arr);
    }
    return Array.from(byFile.entries());
  }, [searchQuery.data]);

  const total = searchQuery.data?.length ?? 0;
  const showingSummary = activeQuery.length >= 2 && !searchQuery.isLoading;

  return (
    <aside style={asideStyle} aria-label="Search">
      <div style={headerStyle}>Search</div>
      <div style={{ padding: 10, borderBottom: '1px solid var(--lk-border)' }}>
        <input
          value={query}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Pesquisar no projeto…"
          aria-label="Buscar no projeto"
          style={inputStyle}
        />
        {showingSummary && (
          <div style={{ marginTop: 8, fontSize: 11, color: 'var(--lk-fg-3)' }}>
            {total === 0 ? 'Nenhum resultado' : `${total} ocorrência${total === 1 ? '' : 's'} em ${grouped.length} arquivo${grouped.length === 1 ? '' : 's'}`}
          </div>
        )}
      </div>

      <div style={{ flex: 1, overflowY: 'auto' }}>
        {searchQuery.isLoading && activeQuery.length >= 2 && <div style={{ padding: 12, fontSize: 11, color: 'var(--lk-fg-3)' }}>Buscando…</div>}
        {searchQuery.error && <div style={{ padding: 12, fontSize: 11, color: 'var(--lk-err)' }}>Erro: {searchQuery.error.message}</div>}
        {activeQuery.length < 2 && !searchQuery.isLoading && (
          <div style={{ padding: 12, fontSize: 11, color: 'var(--lk-fg-3)' }}>Digite ao menos 2 caracteres.</div>
        )}
        {grouped.map(([filePath, hits]) => (
          <div key={filePath} style={{ borderBottom: '1px solid var(--lk-divider)' }}>
            <div
              style={{
                padding: '6px 12px',
                fontSize: 11,
                fontFamily: 'var(--lk-ff-mono)',
                background: 'var(--lk-bg-3)',
                color: 'var(--lk-fg-2)',
                display: 'flex',
                gap: 6,
                alignItems: 'center',
              }}
              title={filePath}
            >
              <Icon name="File" size="sm" />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{filePath}</span>
              <span style={{ flex: 1 }} />
              <span style={{ color: 'var(--lk-fg-3)' }}>{hits.length}</span>
            </div>
            {hits.slice(0, 20).map((h) => (
              <div
                key={`${filePath}:${h.line}`}
                style={{
                  display: 'flex',
                  gap: 8,
                  padding: '3px 12px',
                  fontSize: 11.5,
                  fontFamily: 'var(--lk-ff-mono)',
                }}
              >
                <span style={{ width: 38, color: 'var(--lk-fg-4)', textAlign: 'right', flexShrink: 0 }}>{h.line}</span>
                <span style={{ color: 'var(--lk-fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.content}</span>
              </div>
            ))}
            {hits.length > 20 && (
              <div style={{ padding: '2px 12px 6px', fontSize: 10.5, color: 'var(--lk-fg-4)' }}>+ {hits.length - 20} outras</div>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
