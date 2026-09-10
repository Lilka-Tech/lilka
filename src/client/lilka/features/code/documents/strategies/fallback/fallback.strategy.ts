import { lazy } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerStrategy } from '../../types';

/**
 * Catch-all strategy for binary/unknown files with no dedicated viewer.
 * Lowest priority so any specialized strategy wins first.
 */
export const fallbackStrategy: DocumentViewerStrategy = {
  id: 'fallback',
  title: uiText('components.file.aaf389'),
  priority: -1,
  matches: () => true,
  loadMode: 'none',
  editable: false,
  icon: 'File',
  component: lazy(() => import('./FallbackViewer.js').then((m) => ({ default: m.FallbackViewer }))),
};
