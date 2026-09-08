import type { CodeExplorerTreeDensity } from '@/server/shared/schemas/appearance-schemas';

export type CodeExplorerTreeMetrics = {
  fontSize: number;
  rowMinHeight: number;
  iconSize: number;
  chevronSize: number;
  gridFontSize: number;
  gridLabelFontSize: number;
};

const TREE_METRICS: Record<CodeExplorerTreeDensity, CodeExplorerTreeMetrics> = {
  compact: { fontSize: 12, rowMinHeight: 22, iconSize: 14, chevronSize: 10, gridFontSize: 11, gridLabelFontSize: 11 },
  default: { fontSize: 13, rowMinHeight: 26, iconSize: 16, chevronSize: 11, gridFontSize: 12, gridLabelFontSize: 11 },
  comfortable: { fontSize: 14, rowMinHeight: 30, iconSize: 18, chevronSize: 12, gridFontSize: 13, gridLabelFontSize: 12 },
};

export function resolveCodeExplorerTreeMetrics(density: CodeExplorerTreeDensity | undefined): CodeExplorerTreeMetrics {
  return TREE_METRICS[density ?? 'default'];
}
