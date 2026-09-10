import { lazy } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerStrategy } from '../../types';

export const presentationStrategy: DocumentViewerStrategy = {
  id: 'presentation',
  title: uiText('code.presentation.885d45'),
  priority: 80,
  matches: (d) => ['.pptx', '.ppt', '.ppsx'].includes(d.extension),
  loadMode: 'array-buffer',
  editable: true,
  icon: 'Layers',
  maxRecommendedBytes: 40 * 1024 * 1024,
  component: lazy(() => import('./PptxViewer.js').then((m) => ({ default: m.PptxViewer }))),
};
