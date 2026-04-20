import type { CoworkFilterState } from './components/CoworkHeader';
import { resolveFileVisual } from './components/FileGrid/fileVisual';
import type { EnrichedFile } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;
const MB = 1024 * 1024;

/**
 * Apply the toolbar `Filtrar` popover to a list of enriched files. Filters
 * are ANDed: each dimension either matches or rejects the row. `'any'`
 * means the dimension is a no-op.
 */
export function applyGridFilter(files: EnrichedFile[], filter: CoworkFilterState, now: number = Date.now()): EnrichedFile[] {
  if (filter.type === 'any' && filter.date === 'any' && filter.size === 'any') return files;

  return files.filter((f) => {
    if (filter.type !== 'any') {
      if (filter.type === 'folder') {
        if (!f.isDirectory) return false;
      } else {
        if (f.isDirectory) return false;
        const kind = resolveFileVisual(f).kind;
        if (kind !== filter.type) return false;
      }
    }

    if (filter.date !== 'any') {
      const ms = f.mtime ? new Date(f.mtime).getTime() : NaN;
      if (Number.isNaN(ms)) return false;
      const ageDays = (now - ms) / DAY_MS;
      if (filter.date === 'today' && ageDays >= 1) return false;
      if (filter.date === 'week' && ageDays >= 7) return false;
      if (filter.date === 'month' && ageDays >= 30) return false;
    }

    if (filter.size !== 'any') {
      if (f.isDirectory) return false;
      const size = f.size ?? 0;
      if (filter.size === 'lt1mb' && size >= MB) return false;
      if (filter.size === 'lt10mb' && size >= 10 * MB) return false;
      if (filter.size === 'gt10mb' && size <= 10 * MB) return false;
    }

    return true;
  });
}
