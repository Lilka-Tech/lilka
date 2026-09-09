import { lazy } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import type { DocumentViewerStrategy } from '../../types';

export const mediaStrategy: DocumentViewerStrategy = {
  id: 'media',
  title: uiText('code.media.01fec9'),
  priority: 90,
  matches: (d) => ['.mp4', '.mov', '.webm', '.mkv', '.mp3', '.wav', '.ogg', '.m4a', '.flac'].includes(d.extension),
  loadMode: 'asset-url',
  editable: false,
  icon: 'Film',
  component: lazy(() => import('./MediaViewer.js').then((m) => ({ default: m.MediaViewer }))),
};
