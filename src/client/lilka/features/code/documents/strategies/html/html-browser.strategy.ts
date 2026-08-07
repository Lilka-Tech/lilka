import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

/** Browser-mode strategy selected explicitly from the Cowork file menu. */
export const htmlBrowserStrategy: DocumentViewerStrategy = {
  id: 'html-browser',
  title: 'Navegador HTML',
  priority: 80,
  matches: (descriptor) => ['.html', '.htm'].includes(descriptor.extension),
  loadMode: 'asset-url',
  editable: false,
  icon: 'Web',
  component: lazy(() => import('./HtmlBrowserViewer.js').then((module) => ({ default: module.HtmlBrowserViewer }))),
};
