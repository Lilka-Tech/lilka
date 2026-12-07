import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type CSSProperties, type KeyboardEvent, useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle as sharedInputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { useDebouncedCallback } from '@/client/lilka/hooks';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type SearchHit = {
  filePath: string;
  line: number;
  content: string;
};

const asideStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
};

const headerStyle: CSSProperties = {
  padding: '10px 12px',
  borderBottom: '1px solid var(--lk-border)',
  fontSize: 13,
  fontWeight: 600,
  color: 'var(--lk-fg)',
};

const searchInputStyle: CSSProperties = {
  ...sharedInputStyle,
  fontFamily: 'var(--lk-ff-mono)',
};

const searchControlsStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 10,
  borderBottom: '1px solid var(--lk-border)',
  minWidth: 0,
};

const resultsContainerStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  minWidth: 0,
};

const stateShellStyle: CSSProperties = {
  padding: 12,
  minWidth: 0,
};

const fileHeaderStyle: CSSProperties = {
  padding: '6px 12px',
  fontSize: 11,
  fontFamily: 'var(--lk-ff-mono)',
  background: 'var(--lk-bg-3)',
  color: 'var(--lk-fg-2)',
  display: 'flex',
  gap: 6,
  alignItems: 'center',
  minWidth: 0,
};

const filePathStyle: CSSProperties = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const hitRowStyle: CSSProperties = {
  display: 'flex',
  gap: 8,
  padding: '3px 12px',
  fontSize: 11.5,
  fontFamily: 'var(--lk-ff-mono)',
  minWidth: 0,
};

const hitContentStyle: CSSProperties = {
  minWidth: 0,
  color: 'var(--lk-fg)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const searchButtonStyle: CSSProperties = {
  width: '100%',
  minHeight: 44,
  minWidth: 0,
  justifyContent: 'center',
  overflow: 'hidden',
};

const searchButtonTextStyle: CSSProperties = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const summaryStyle: CSSProperties = {
  fontSize: 11,
  color: 'var(--lk-fg-3)',
  minWidth: 0,
  overflowWrap: 'anywhere',
};

const hiddenHitsStyle: CSSProperties = {
  padding: '2px 12px 6px',
  fontSize: 10.5,
  color: 'var(--lk-fg-4)',
  minWidth: 0,
  overflowWrap: 'anywhere',
};

/**
 * CodeSearchPanel — debounced grep across the current project via
 * `filesystemRouter.searchFiles`. Results group by file with a click handler
 * intentionally omitted today (Monaco integration tracked separately); we
 * surface file:line inline so users can hop through the terminal or their
 * own navigation.
 */
export function CodeSearchPanel() {
  const { projectRoot, workspaceBoundaryRoot } = useProject();
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const searchQuery = trpc.filesystemRouter.searchFiles.useQuery(
    { path: projectRoot ?? '', query: activeQuery, projectRoot: workspaceBoundaryRoot },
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
    const data = (searchQuery.data ?? []) as unknown as SearchHit[];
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
  const canSearchNow = query.trim().length >= 2;

  const submitSearch = useCallback(() => {
    setActiveQuery(query.trim());
  }, [query]);

  return (
    <aside style={asideStyle} aria-label={uiText('code.search.project.63df15')}>
      <div style={headerStyle}>{uiText('components.search.670e4a')}</div>
      <div style={searchControlsStyle}>
        <input
          value={query}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={uiText('code.search.text.symbols.or.paths.9fd4cb')}
          aria-label={uiText('code.search.project.63df15')}
          style={searchInputStyle}
          spellCheck={false}
        />
        <Button
          size="sm"
          variant="default"
          leftIcon={<Icon name="Search" size="sm" />}
          onClick={submitSearch}
          disabled={!canSearchNow}
          style={searchButtonStyle}
        >
          <span style={searchButtonTextStyle}>{uiText('code.search.project.63df15')}</span>
        </Button>
        {showingSummary && (
          <div style={summaryStyle}>
            {total === 0
              ? uiText('code.no.results.44deb7')
              : uiText('code.match.in.file.204c33', { value0: total, value2: grouped.length, value3: grouped.length === 1 ? '' : 's', count: total })}
          </div>
        )}
      </div>

      <div style={resultsContainerStyle}>
        {!projectRoot && (
          <div style={stateShellStyle}>
            <EmptyState
              icon="FolderOpen"
              title={uiText('code.open.a.project.to.search.68b7db')}
              description={uiText('code.search.uses.the.active.code.folder.to.find.text.8229b8')}
              density="inline"
              role="note"
            />
          </div>
        )}
        {searchQuery.isLoading && activeQuery.length >= 2 && (
          <div style={stateShellStyle}>
            <InlineStatus compact icon="Search">
              {uiText('code.searching.the.current.project.2153fb')}
            </InlineStatus>
          </div>
        )}
        {searchQuery.error && (
          <div style={stateShellStyle}>
            <InlineStatus tone="error" title={uiText('code.could.not.search.e9f966')} compact>
              {searchQuery.error.message}
            </InlineStatus>
          </div>
        )}
        {projectRoot && activeQuery.length < 2 && !searchQuery.isLoading && (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Search"
              title={uiText('components.enter.at.least.2.characters.6f143a')}
              description={uiText('code.use.search.to.find.symbols.code.snippets.or.file.7be112')}
              density="inline"
              role="note"
            />
          </div>
        )}
        {projectRoot && activeQuery.length >= 2 && !searchQuery.isLoading && !searchQuery.error && total === 0 && (
          <div style={stateShellStyle}>
            <EmptyState
              icon="Search"
              title={uiText('code.no.matches.found.76c749')}
              description={uiText('code.the.search.for.returned.no.files.check.the.4eaf1c', { value0: activeQuery })}
              density="inline"
              role="status"
            />
          </div>
        )}
        {grouped.map(([filePath, hits]) => (
          <div key={filePath} style={{ borderBottom: '1px solid var(--lk-divider)' }}>
            <div style={fileHeaderStyle} title={filePath}>
              <Icon name="File" size="sm" />
              <span style={filePathStyle}>{filePath}</span>
              <span style={{ flex: 1, minWidth: 0 }} />
              <Text as="span" tone="muted" style={{ flexShrink: 0 }}>{hits.length}</Text>
            </div>
            {hits.slice(0, 20).map((h) => (
              <div key={`${filePath}:${h.line}`} style={hitRowStyle} title={`${filePath}:${h.line}`}>
                <Text as="span" tone="subtle" style={{ width: 38, textAlign: 'right', flexShrink: 0 }}>{h.line}</Text>
                <span style={hitContentStyle}>{h.content || uiText('components.empty.line.5d99d0')}</span>
              </div>
            ))}
            {hits.length > 20 && (
              <div style={hiddenHitsStyle}>
                {hits.length - 20} {uiText('code.hidden.matches.4d220e')}
              </div>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
