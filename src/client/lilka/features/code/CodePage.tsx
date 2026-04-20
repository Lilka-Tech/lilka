import { FolderBrowser } from '@client/lilka/features/code/components/organisms/FolderBrowser/FolderBrowser';
import { EditorProvider } from '@client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@client/lilka/features/code/contexts/ProjectContext';
import { TerminalProvider } from '@client/lilka/features/code/contexts/TerminalContext';
import { type CSSProperties, useCallback, useEffect, useState } from 'react';
import { Icon } from '../../components/atoms/Icon';
import { CodeActivityBar, type CodeActivityPanel } from './components/organisms/CodeActivityBar';
import { CodeAIHint } from './components/organisms/CodeAIHint';
import { CodeChatPanel } from './components/organisms/CodeChatPanel';
import { CodeEditorArea } from './components/organisms/CodeEditorArea';
import { CodeExplorer } from './components/organisms/CodeExplorer';
import { CodeSourceControl } from './components/organisms/CodeSourceControl';
import { CodeStatusBar } from './components/organisms/CodeStatusBar';
import { CodeTerminalPanel } from './components/organisms/CodeTerminalPanel';

const shellStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  minHeight: 0,
  background: 'var(--lk-bg-2)',
};

const editorColumnStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  background: 'var(--lk-bg)',
};

const landingStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 16,
  padding: 32,
  background: 'var(--lk-bg)',
};

function Landing() {
  const { setProjectRoot } = useProject();
  const [showBrowser, setShowBrowser] = useState(false);
  const [manualPath, setManualPath] = useState('');

  const handleSelect = useCallback(
    (absolutePath: string) => {
      setProjectRoot(absolutePath);
      setShowBrowser(false);
    },
    [setProjectRoot],
  );

  return (
    <main style={landingStyle} aria-label="Code — open folder">
      {showBrowser && <FolderBrowser onSelect={handleSelect} onCancel={() => setShowBrowser(false)} />}

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 600, color: 'var(--lk-fg)', letterSpacing: -0.2 }}>Lilka Code</div>
        <div style={{ fontSize: 13, color: 'var(--lk-fg-3)' }}>Abra uma pasta para começar a compor.</div>
      </div>

      <button type="button" className="lk-btn lk-accent" style={{ height: 36, padding: '0 14px', gap: 8 }} onClick={() => setShowBrowser(true)}>
        <Icon name="Folder" size="md" />
        Abrir pasta
      </button>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--lk-fg-4)' }}>
        <span style={{ display: 'inline-block', width: 32, height: 1, background: 'var(--lk-border)' }} />
        <span>ou informe o caminho</span>
        <span style={{ display: 'inline-block', width: 32, height: 1, background: 'var(--lk-border)' }} />
      </div>

      <input
        type="text"
        placeholder="/path/to/project"
        value={manualPath}
        onChange={(e) => setManualPath(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && manualPath.trim()) {
            setProjectRoot(manualPath.trim());
          }
        }}
        style={{
          width: 360,
          maxWidth: '80%',
          border: '1px solid var(--lk-border)',
          borderRadius: 8,
          padding: '8px 12px',
          background: 'var(--lk-panel)',
          color: 'var(--lk-fg)',
          fontSize: 13,
          fontFamily: 'var(--lk-ff-mono)',
          outline: 'none',
        }}
      />
    </main>
  );
}

function CodePageInner() {
  const { projectRoot } = useProject();
  const [activePanel, setActivePanel] = useState<CodeActivityPanel>('files');
  const [cursor, setCursor] = useState<{ line: number; col: number }>({ line: 1, col: 1 });
  const [activeAgencyName, setActiveAgencyName] = useState<string | null>(null);
  const [terminalOpen, setTerminalOpen] = useState(false);

  const handleCursorChange = useCallback((line: number, col: number) => {
    setCursor({ line, col });
  }, []);

  const handleActiveAgencyChange = useCallback((name: string | null) => {
    setActiveAgencyName(name);
  }, []);

  const toggleTerminal = useCallback(() => {
    setTerminalOpen((v) => !v);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        setTerminalOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (!projectRoot) {
    return <Landing />;
  }

  return (
    <div style={shellStyle}>
      <CodeActivityBar activePanel={activePanel} onPanelChange={setActivePanel} />
      {activePanel === 'files' && <CodeExplorer />}
      {activePanel === 'search' && (
        <aside
          style={{
            width: 220,
            flexShrink: 0,
            background: 'var(--lk-bg-2)',
            borderRight: '1px solid var(--lk-border)',
            padding: 12,
            fontSize: 12,
            color: 'var(--lk-fg-3)',
          }}
        >
          Search — em breve
        </aside>
      )}
      {activePanel === 'git' && <CodeSourceControl />}
      {activePanel === 'ai' && <CodeAIHint />}
      <div style={editorColumnStyle}>
        <CodeEditorArea onCursorChange={handleCursorChange} />
        {terminalOpen && <CodeTerminalPanel onClose={() => setTerminalOpen(false)} />}
        <CodeStatusBar
          line={cursor.line}
          column={cursor.col}
          activeAgencyName={activeAgencyName ?? 'Spec-Driven Dev'}
          onToggleTerminal={toggleTerminal}
          terminalOpen={terminalOpen}
        />
      </div>
      <CodeChatPanel onActiveAgencyChange={handleActiveAgencyChange} />
    </div>
  );
}

export function CodePage() {
  return (
    <ProjectProvider>
      <EditorProvider>
        <TerminalProvider>
          <CodePageInner />
        </TerminalProvider>
      </EditorProvider>
    </ProjectProvider>
  );
}
