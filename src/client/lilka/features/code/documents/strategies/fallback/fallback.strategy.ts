import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

/**
 * Catch-all strategy for binary/unknown files with no dedicated viewer.
 * Lowest priority so any specialized strategy wins first.
 */
export const fallbackStrategy: DocumentViewerStrategy = {
  id: 'fallback',
  title: 'Arquivo',
  priority: -1,
  matches: () => true,
  loadMode: 'none',
  editable: false,
  icon: 'File',
  component: lazy(() => import('./FallbackViewer.js').then((m) => ({ default: m.FallbackViewer }))),
};
