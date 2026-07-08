import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

export const imageStrategy: DocumentViewerStrategy = {
  id: 'image',
  title: 'Imagem',
  priority: 90,
  matches: (d) => ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.svg', '.avif'].includes(d.extension),
  loadMode: 'asset-url',
  editable: false,
  icon: 'Image',
  component: lazy(() => import('./ImageViewer.js').then((m) => ({ default: m.ImageViewer }))),
};
