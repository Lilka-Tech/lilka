import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

/** HTML preview + source editor with the same read/edit toolbar as Markdown. */
export const htmlStrategy: DocumentViewerStrategy = {
  id: 'html',
  title: 'HTML',
  priority: 70,
  matches: (descriptor) => ['.html', '.htm'].includes(descriptor.extension),
  loadMode: 'text',
  editable: true,
  icon: 'Web',
  component: lazy(() => import('./HtmlViewer.js').then((module) => ({ default: module.HtmlViewer }))),
};
