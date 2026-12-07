import type { CSSProperties } from 'react';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';

export interface VersionsTabProps {
  agencyId: string;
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
