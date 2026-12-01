import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';

export interface VersionsTabProps {
  agencyId: string;
}

interface DiffData {
  metadataChanges: Array<{ field: string; from: unknown; to: unknown }>;
  additions: Array<{ id?: string; name?: string }>;
  removals: Array<{ id?: string; name?: string }>;
  modifications: Array<{ id?: string; name?: string; changes: Array<{ field?: string; from?: unknown; to?: unknown }> }>;
}

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  padding: 'clamp(16px, 3vw, 32px)',
  overflowY: 'auto',
  background: 'var(--lk-bg-2)',
  position: 'relative',
};

const stateShellStyle: CSSProperties = {
  minHeight: 260,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

/**
 * Decision D8: Agency definitions live in `.agents/agencies/{name}/agency.yaml`.
 * Versioning is delegated directly to Git when the workspace is a Git repository.
 */
export function VersionsTab({ agencyId: _agencyId }: VersionsTabProps) {
  return (
    <div style={rootStyle}>
      <div style={stateShellStyle}>
        <EmptyState icon="Git" title={uiText('agencies.versions.git.title')} description={uiText('agencies.versions.git.description')} density="inline" />
      </div>
    </div>
  );
}

export function compareAgencyVersionSnapshots(from: Record<string, unknown>, to: Record<string, unknown>): DiffData {
  const fields = [...new Set([...Object.keys(from), ...Object.keys(to)])].filter((field) => field !== 'projectId').sort();
  return {
    metadataChanges: fields
      .filter((field) => JSON.stringify(from[field]) !== JSON.stringify(to[field]))
      .map((field) => ({ field, from: from[field], to: to[field] })),
    additions: [],
    removals: [],
    modifications: [],
  };
}
