import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type KeyboardEvent, useCallback, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle as sharedInputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Text } from '@/client/lilka/components/ui/text';
import { useDebouncedCallback } from '@/client/lilka/hooks';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import styles from './CodeSearchPanel.module.css';

type SearchHit = {
  filePath: string;
  line: number;
  content: string;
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
    <aside className={styles.aside} aria-label={uiText('code.search.project.63df15')}>
      <div className={styles.header}>{uiText('components.search.670e4a')}</div>
      <div className={styles.controls}>
        <input
          value={query}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={uiText('code.search.text.symbols.or.paths.9fd4cb')}
          aria-label={uiText('code.search.project.63df15')}
          className={styles.searchInput}
          style={sharedInputStyle}
          spellCheck={false}
        />
        <Button
          size="sm"
          variant="default"
          leftIcon={<Icon name="Search" size="sm" />}
          onClick={submitSearch}
          disabled={!canSearchNow}
          className={styles.searchButton}
        >
          <span className={styles.searchButtonText}>{uiText('code.search.project.63df15')}</span>
        </Button>
        {showingSummary && (
          <div className={styles.summary}>
            {total === 0
              ? uiText('code.no.results.44deb7')
              : uiText('code.match.in.file.204c33', { value0: total, value2: grouped.length, value3: grouped.length === 1 ? '' : 's', count: total })}
          </div>
        )}
      </div>

      <div className={styles.results}>
        {!projectRoot && (
          <div className={styles.stateShell}>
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
          <div className={styles.stateShell}>
            <InlineStatus compact icon="Search">
              {uiText('code.searching.the.current.project.2153fb')}
            </InlineStatus>
          </div>
        )}
        {searchQuery.error && (
          <div className={styles.stateShell}>
            <InlineStatus tone="error" title={uiText('code.could.not.search.e9f966')} compact>
              {searchQuery.error.message}
            </InlineStatus>
          </div>
        )}
        {projectRoot && activeQuery.length < 2 && !searchQuery.isLoading && (
          <div className={styles.stateShell}>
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
          <div className={styles.stateShell}>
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
          <div key={filePath} className={styles.fileGroup}>
            <div className={styles.fileHeader} title={filePath}>
              <Icon name="File" size="sm" />
              <span className={styles.filePath}>{filePath}</span>
              <span className={styles.fileHeaderSpacer} />
              <Text as="span" tone="muted" className={styles.hitCount}>
                {hits.length}
              </Text>
            </div>
            {hits.slice(0, 20).map((h) => (
              <div key={`${filePath}:${h.line}`} className={styles.hitRow} title={`${filePath}:${h.line}`}>
                <Text as="span" tone="subtle" className={styles.hitLine}>
                  {h.line}
                </Text>
                <span className={styles.hitContent}>{h.content || uiText('components.empty.line.5d99d0')}</span>
              </div>
            ))}
            {hits.length > 20 && (
              <div className={styles.hiddenHits}>
                {hits.length - 20} {uiText('code.hidden.matches.4d220e')}
              </div>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
