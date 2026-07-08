import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

export const presentationStrategy: DocumentViewerStrategy = {
  id: 'presentation',
  title: 'Apresenta\u00e7\u00e3o',
  priority: 80,
  matches: (d) => ['.pptx', '.ppt', '.ppsx'].includes(d.extension),
  loadMode: 'array-buffer',
  editable: true,
  icon: 'Layers',
  maxRecommendedBytes: 40 * 1024 * 1024,
  component: lazy(() => import('./PptxViewer.js').then((m) => ({ default: m.PptxViewer }))),
};
