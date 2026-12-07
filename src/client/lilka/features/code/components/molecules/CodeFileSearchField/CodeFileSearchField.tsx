import { useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { type CSSProperties, type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle as sharedInputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Text } from '@/client/lilka/components/ui/text';
import { useDebouncedCallback } from '@/client/lilka/hooks';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type SearchHit = {
  filePath: string;
  line: number;
  content: string;
};

export interface CodeFileSearchFieldProps {
  onOpenFile: (path: string) => void;
  compact?: boolean;
}

const fieldWrapStyle: CSSProperties = {
  position: 'relative',
  flex: 1,
  minWidth: 0,
};

const inputStyle: CSSProperties = {
  ...sharedInputStyle,
  height: 28,
  minHeight: 28,
  padding: '0 8px 0 24px',
  fontSize: 11.5,
  fontFamily: 'var(--lk-ff-mono)',
  borderRadius: 6,
};

const dropdownStyle: CSSProperties = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 'calc(100% + 4px)',
  maxHeight: 220,
  overflowY: 'auto',
  background: 'var(--lk-panel-solid)',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  boxShadow: 'var(--lk-sh-pop, var(--lk-sh-3))',
  zIndex: 'var(--lk-z-dropdown)',
  padding: 4,
};

const resultButtonStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  padding: '6px 8px',
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  color: 'var(--lk-fg-2)',
  fontFamily: 'var(--lk-ff-mono)',
  fontSize: 11,
  textAlign: 'left',
  cursor: 'pointer',
  minWidth: 0,
};

function basename(path: string): string {
  const lastSlash = path.lastIndexOf('/');
  return lastSlash === -1 ? path : path.slice(lastSlash + 1);
}

export function CodeFileSearchField({ onOpenFile, compact = false }: CodeFileSearchFieldProps) {
  const { projectRoot, workspaceBoundaryRoot } = useProject();
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const runSearch = useDebouncedCallback((value: string) => {
    setActiveQuery(value.trim());
  }, 250);

  const searchQuery = trpc.filesystemRouter.searchFiles.useQuery(
    { path: projectRoot ?? '', query: activeQuery, projectRoot: workspaceBoundaryRoot },
    {
      enabled: !!projectRoot && activeQuery.length >= 2,
      retry: false,
    },
  );

  const fileResults = useMemo(() => {
    const data = (searchQuery.data ?? []) as unknown as SearchHit[];
    const byFile = new Map<string, number>();
    for (const hit of data) {
      byFile.set(hit.filePath, (byFile.get(hit.filePath) ?? 0) + 1);
    }
    return Array.from(byFile.entries())
      .map(([filePath, hits]) => ({ filePath, hits }))
      .slice(0, 16);
  }, [searchQuery.data]);

  const showDropdown = open && activeQuery.length >= 2;

  useEffect(() => {
    if (!showDropdown) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [showDropdown]);

  const handleChange = useCallback(
    (value: string) => {
      setQuery(value);
      runSearch(value);
      setOpen(true);
    },
    [runSearch],
  );

  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      event.currentTarget.blur();
    }
  }, []);

  const selectFile = useCallback(
    (filePath: string) => {
      onOpenFile(filePath);
      setOpen(false);
      setQuery('');
      setActiveQuery('');
    },
    [onOpenFile],
  );

  return (
    <div ref={wrapRef} style={fieldWrapStyle}>
      <Icon
        name="Search"
        size="sm"
        style={{
          position: 'absolute',
          left: compact ? 7 : 7,
          top: '50%',
          transform: 'translateY(-50%)',
          color: 'var(--lk-fg-4)',
          pointerEvents: 'none',
        }}
      />
      <input
        value={query}
        onChange={(event) => handleChange(event.target.value)}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={uiText('code.search.files.dfcbfa')}
        aria-label={uiText('code.search.project.files.498e05')}
        aria-haspopup="listbox"
        style={{
          ...inputStyle,
          height: compact ? 26 : 28,
          minHeight: compact ? 26 : 28,
          padding: compact ? '0 8px 0 23px' : '0 8px 0 24px',
          fontSize: compact ? 11 : 11.5,
          borderRadius: compact ? 5 : 6,
          lineHeight: compact ? '26px' : undefined,
          border: compact ? 'none' : inputStyle.border,
          background: compact ? 'transparent' : inputStyle.background,
        }}
        spellCheck={false}
      />
      {showDropdown && (
        <div role="listbox" aria-label={uiText('code.files.found.946db2')} style={dropdownStyle}>
          {searchQuery.isLoading && <Text as="div" size={11} tone="muted" style={{ padding: '8px 10px' }}>{uiText('components.searching.cc798c')}</Text>}
          {!searchQuery.isLoading && fileResults.length === 0 && (
            <Text as="div" size={11} tone="muted" style={{ padding: '8px 10px' }}>{uiText('code.no.files.found.1a3dd6')}</Text>
          )}
          {fileResults.map(({ filePath, hits }) => (
            <button key={filePath} type="button" role="option" onClick={() => selectFile(filePath)} style={resultButtonStyle} title={filePath}>
              <Icon name="File" size="sm" style={{ flexShrink: 0, color: 'var(--lk-fg-4)' }} />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{basename(filePath)}</span>
              <Text as="span" size={10} tone="subtle" style={{ flexShrink: 0 }}>{hits}</Text>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
