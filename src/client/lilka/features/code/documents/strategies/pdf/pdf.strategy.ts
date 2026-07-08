import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

export const pdfStrategy: DocumentViewerStrategy = {
  id: 'pdf',
  title: 'PDF',
  priority: 80,
  matches: (d) => d.extension === '.pdf',
  loadMode: 'asset-url',
  editable: false,
  icon: 'File',
  component: lazy(() => import('./PdfViewer.js').then((m) => ({ default: m.PdfViewer }))),
  aiActions: [
    {
      id: 'summarize',
      label: 'Resumir PDF',
      icon: 'Sparkles',
      buildPrompt: () => 'Resuma este PDF e destaque os pontos principais.',
    },
  ],
};
