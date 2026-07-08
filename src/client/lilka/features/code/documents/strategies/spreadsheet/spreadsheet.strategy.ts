import { lazy } from 'react';
import type { DocumentViewerStrategy } from '../../types';

export const spreadsheetStrategy: DocumentViewerStrategy = {
  id: 'spreadsheet',
  title: 'Planilha',
  priority: 80,
  matches: (d) => ['.xlsx', '.xls', '.xlsm', '.csv', '.tsv'].includes(d.extension),
  loadMode: 'array-buffer',
  editable: true,
  icon: 'Grid',
  maxRecommendedBytes: 25 * 1024 * 1024,
  component: lazy(() => import('./SpreadsheetViewer.js').then((m) => ({ default: m.SpreadsheetViewer }))),
};
