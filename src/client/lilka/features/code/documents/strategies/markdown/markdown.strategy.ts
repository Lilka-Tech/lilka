import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

/**
 * Markdown preview + plain-text editor. Skips files under `/.specs/` so the
 * AI spec-driven flow keeps opening them in Monaco.
 */
export const markdownStrategy: DocumentViewerStrategy = {
  id: 'markdown',
  title: 'Markdown',
  priority: 70,
  matches: (d) => ['.md', '.mdx', '.markdown'].includes(d.extension) && !d.path.includes('/.specs/'),
  loadMode: 'text',
  editable: true,
  icon: 'File',
  component: lazy(() => import('./MarkdownViewer.js').then((m) => ({ default: m.MarkdownViewer }))),
};
