import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

export const wordStrategy: DocumentViewerStrategy = {
  id: 'word',
  title: 'Word',
  priority: 80,
  matches: (d) => ['.docx', '.doc'].includes(d.extension),
  loadMode: 'array-buffer',
  editable: true,
  icon: 'File',
  maxRecommendedBytes: 25 * 1024 * 1024,
  component: lazy(() => import('./WordViewer.js').then((m) => ({ default: m.WordViewer }))),
};
