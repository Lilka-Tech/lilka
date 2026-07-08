import type { DocumentViewerProps } from '../../types';

/**
 * Defensive placeholder. Code/text files are rendered by the Monaco slot in
 * `CodeEditorArea`; this component only appears if a `monaco-text` strategy is
 * ever routed through the viewer host directly.
 */
export function CodeTextViewer(_props: DocumentViewerProps) {
  return (
    <div style={{ padding: 16, fontSize: 12.5, color: 'var(--lk-fg-3)' }} role="status">
      Este arquivo é exibido no editor de código.
    </div>
  );
}

export default CodeTextViewer;
