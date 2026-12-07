import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './VersionsTab.module.css';

export interface VersionsTabProps {
  agencyId: string;
}



/**
 * Decision D8: Agency definitions live in `.agents/agencies/{name}/agency.yaml`.
 * Versioning is delegated directly to Git when the workspace is a Git repository.
 */
export function VersionsTab({ agencyId: _agencyId }: VersionsTabProps) {
  return (
    <div className={styles.root}>
      <div className={styles.stateShell}>
        <EmptyState icon="Git" title={uiText('agencies.versions.git.title')} description={uiText('agencies.versions.git.description')} density="inline" />
      </div>
    </div>
  );
}
