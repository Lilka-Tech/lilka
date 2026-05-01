import { useEditorTabs } from '@client/lilka/features/code/hooks/useEditorTabs';
import { useMonacoEditor } from '@client/lilka/features/code/hooks/useMonacoEditor';
import { type CSSProperties, type KeyboardEvent, type MouseEvent, useCallback, useEffect } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { getCodiconForFile } from '@/client/lilka/features/appearance/vscode-icons';
import { useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { trpcClient } from '@/client/lilka/service';

const containerStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  background: 'var(--lk-bg)',
};

const tabsBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'stretch',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
  minHeight: 34,
};

function isAiSpecPath(path: string): boolean {
  return path.includes('/.specs/') && /\.(md|mdx)$/i.test(path);
}

function basename(path: string): string {
  const idx = path.lastIndexOf('/');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

interface CodeEditorAreaProps {
  /** Cursor-position reporter — wired to the Status bar `Ln X, Col Y` cell. */
  onCursorChange?: (line: number, col: number) => void;
}

/**
 * CodeEditorArea — re-skin of tabs + Monaco. Reuses `useEditorTabs`
 * (EditorContext) and `useMonacoEditor` from v0 so Monaco behaviour stays
 * intact; only the tabs bar is restyled to the mock (34px, accent
 * top-border on active, Sparkles on AI spec files).
 */
export function CodeEditorArea({ onCursorChange }: CodeEditorAreaProps) {
  const { openFiles, activeFilePath, setActiveFile, closeFile, markDirty } = useEditorTabs();
  const { projectRoot } = useProject();

  const onContentChange = useCallback(
    (path: string) => {
      markDirty(path, true);
    },
    [markDirty],
  );

  const {
    containerRef,
    openFile: monacoOpen,
    closeFile: monacoClose,
    getContent,
  } = useMonacoEditor({
    onCursorChange,
    onContentChange,
  });

  useEffect(() => {
    if (!activeFilePath) return;
    const file = openFiles.find((f) => f.path === activeFilePath);
    if (!file) return;

    const existing = getContent(activeFilePath);
    if (existing !== null) {
      monacoOpen(activeFilePath, existing, file.language);
      return;
    }

    trpcClient.filesystemRouter.readFile.query({ path: activeFilePath }).then((content) => {
      monacoOpen(activeFilePath, content ?? '', file.language);
    });
  }, [activeFilePath, getContent, monacoOpen, openFiles]);

  const handleCloseTab = useCallback(
    (e: MouseEvent, path: string) => {
      e.stopPropagation();
      monacoClose(path);
      closeFile(path);
    },
    [closeFile, monacoClose],
  );

  const handleTabKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>, path: string) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setActiveFile(path);
      }
    },
    [setActiveFile],
  );

  return (
    <div style={containerStyle}>
      <div style={tabsBarStyle} role="tablist" aria-label="Open files">
        {openFiles.map((tab) => {
          const active = tab.path === activeFilePath;
          const ai = isAiSpecPath(tab.path);
          return (
            <div
              key={tab.path}
              role="tab"
              aria-selected={active}
              tabIndex={0}
              onClick={() => setActiveFile(tab.path)}
              onKeyDown={(e) => handleTabKeyDown(e, tab.path)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '0 12px',
                background: active ? 'var(--lk-bg)' : 'transparent',
                borderRight: '1px solid var(--lk-border)',
                borderTop: `2px solid ${active ? 'var(--lk-accent)' : 'transparent'}`,
                color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                fontSize: 11.5,
                fontFamily: 'var(--lk-ff-mono)',
                cursor: 'pointer',
                userSelect: 'none',
                outline: 'none',
              }}
            >
              <i
                className={`codicon ${getCodiconForFile(basename(tab.path), false, false)}`}
                style={{ fontSize: 13, color: ai ? 'var(--lk-accent)' : 'var(--lk-fg-4)', flexShrink: 0 }}
              />
              <span>{basename(tab.path)}</span>
              {tab.isDirty && <span style={{ width: 6, height: 6, borderRadius: 999, background: 'var(--lk-fg-3)' }} />}
              {ai && <Icon name="Sparkles" size="sm" style={{ color: 'var(--lk-accent)', width: 10, height: 10 }} />}
              <button
                type="button"
                aria-label={`Close ${basename(tab.path)}`}
                onClick={(e) => handleCloseTab(e, tab.path)}
                style={{
                  marginLeft: 2,
                  display: 'grid',
                  placeItems: 'center',
                  width: 14,
                  height: 14,
                  border: 0,
                  background: 'transparent',
                  color: 'var(--lk-fg-4)',
                  cursor: 'pointer',
                  borderRadius: 3,
                }}
              >
                <Icon name="X" size="sm" style={{ width: 10, height: 10 }} />
              </button>
            </div>
          );
        })}
        <div style={{ flex: 1 }} />
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '0 16px',
          height: 24,
          background: 'var(--lk-bg)',
          color: 'var(--lk-fg-3)',
          fontSize: 11,
          fontFamily: 'var(--lk-ff-mono)',
          borderBottom: '1px solid var(--lk-border)',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
      >
        {activeFilePath &&
          activeFilePath
            .replace(projectRoot ? `${projectRoot}/` : '', '')
            .replace(/^\/+/, '')
            .split('/')
            .map((part, i, arr) => (
              <span key={`${part}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ color: i === arr.length - 1 ? 'var(--lk-fg)' : 'inherit' }}>{part}</span>
                {i < arr.length - 1 && <Icon name="ChevR" size="sm" style={{ width: 10, height: 10, opacity: 0.5 }} />}
              </span>
            ))}
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden', position: 'relative' }}>
        <div ref={containerRef} style={{ flex: 1, minHeight: 0, display: openFiles.length === 0 ? 'none' : undefined }} />
        {openFiles.length === 0 && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: 24,
              textAlign: 'center',
              fontSize: 12.5,
              color: 'var(--lk-fg-3)',
            }}
          >
            <Icon name="CodeM" size="lg" style={{ color: 'var(--lk-accent)' }} />
            <span style={{ color: 'var(--lk-fg)', fontSize: 15, fontWeight: 600 }}>Nenhum arquivo aberto</span>
            <span style={{ maxWidth: 360, lineHeight: 1.5 }}>Abra um arquivo no painel do Code, use a busca ou peça ajuda ao chat do workspace.</span>
          </div>
        )}
      </div>
    </div>
  );
}
