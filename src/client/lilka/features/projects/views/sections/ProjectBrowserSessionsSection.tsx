import { BrowserSessionsView } from '@/client/lilka/features/console/views/BrowserSessionsView';
import { HarnessSection } from '../../components/HarnessSection';

export function ProjectBrowserSessionsSection() {
  return (
    <HarnessSection id="harness-browser" variant="panel" icon="Web" title="Sessões Browser" description="Sessões persistidas para automação via browse CLI.">
      <BrowserSessionsView embedded />
    </HarnessSection>
  );
}
