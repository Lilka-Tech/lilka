import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerProps } from '../../types';
import styles from './CodeTextViewer.module.css';

/**
 * Defensive placeholder. Code/text files are rendered by the Monaco slot in
 * `CodeEditorArea`; this component only appears if a `monaco-text` strategy is
 * ever routed through the viewer host directly.
 */
export function CodeTextViewer(_props: DocumentViewerProps) {
  return (
    <Text as="div" size={12} tone="muted" className={styles.status} role="status">
      {uiText('code.this.file.is.displayed.in.the.code.editor.99125b')}
    </Text>
  );
}

export default CodeTextViewer;
