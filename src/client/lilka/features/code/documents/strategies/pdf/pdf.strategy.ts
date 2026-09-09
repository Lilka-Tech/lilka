import { lazy } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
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
      label: uiText('components.summarize.pdf.6d5aa4'),
      icon: 'Sparkles',
      buildPrompt: () => 'Resuma este PDF e destaque os pontos principais.',
    },
  ],
};
