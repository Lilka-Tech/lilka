import { EditorialPanel } from '@/client/lilka/components/ui/EditorialSurface';
import { t as uiText } from '@/client/lilka/i18n';
import { useActiveProject } from '../../contexts/ActiveProjectContext';
import { WorkBrowserProfilePanel } from '../../views/browser/profile/WorkBrowserProfilePanel';

export function HarnessBrowserContent() {
  const { projectId } = useActiveProject();
  if (!projectId) return null;

  return (
    <div style={{ padding: 20, maxWidth: 820, width: '100%' }}>
      <EditorialPanel title={uiText('browser.profile.title')} description={uiText('browser.profile.sectionDescription')}>
        <WorkBrowserProfilePanel projectId={projectId} />
      </EditorialPanel>
    </div>
  );
}
