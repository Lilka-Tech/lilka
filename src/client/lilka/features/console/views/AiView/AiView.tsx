import { useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { t as uiText } from '@/client/lilka/i18n';
import { ComputerUseTab } from '../SettingsView/tabs/ComputerUseTab';
import { ExecutionRecoveryTab } from '../SettingsView/tabs/ExecutionRecoveryTab';
import { ModelsTab } from '../SettingsView/tabs/ModelsTab';
import { ProvidersTab } from '../SettingsView/tabs/ProvidersTab';
import { TranscriptionTab } from '../SettingsView/tabs/TranscriptionTab';
import { UpdatesTab } from '../SettingsView/tabs/UpdatesTab';
import { OAuthTab } from './OAuthTab';
import { UsageTab } from './UsageTab';

type AiCategory = 'models' | 'providers' | 'oauth' | 'usage' | 'transcription' | 'computer-use' | 'execution' | 'updates';

const AI_CATEGORIES: ContextNavItem[] = [
  { id: 'models', label: 'Models', icon: 'Model' },
  { id: 'providers', label: 'Providers', icon: 'Tool' },
  { id: 'oauth', label: 'OAuth', icon: 'Lock' },
  { id: 'usage', label: 'Usage', icon: 'Activity' },
  { id: 'transcription', label: uiText('console.transcription.cd57aa'), icon: 'Mic' },
  { id: 'computer-use', label: 'Computer Use', icon: 'Lock' },
  { id: 'execution', label: uiText('console.execution.52a6ac'), icon: 'Activity' },
  { id: 'updates', label: uiText('console.updates.cfeb11'), icon: 'Download' },
];

export function AiView() {
  const [category, setCategory] = useState<AiCategory>('models');

  return (
    <WorkspaceShell>
      <ContextNav
        items={AI_CATEGORIES}
        activeId={category}
        onSelect={(id) => setCategory(id as AiCategory)}
        ariaLabel={uiText('components.ai.categories.879059')}
      />
      <AiContentArea category={category} />
    </WorkspaceShell>
  );
}
function AiContentArea({ category }: { category: AiCategory }) {
  switch (category) {
    case 'models':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Models']}
          title="Models"
          description={uiText('components.configured.and.synced.models.and.their.capabilities.2461d6')}
          icon="Model"
        >
          <ModelsTab />
        </ContentShell>
      );
    case 'providers':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Providers']}
          title="Providers"
          description={uiText('console.configured.ai.providers.and.their.authentication.f56fc0')}
          icon="Tool"
        >
          <ProvidersTab />
        </ContentShell>
      );
    case 'oauth':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'OAuth']}
          title="OAuth"
          description={uiText('console.account.connections.for.using.models.included.in.subscriptions.2bd33a')}
          icon="Lock"
        >
          <OAuthTab />
        </ContentShell>
      );
    case 'usage':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Usage']}
          title="Usage"
          description={uiText('console.recorded.usage.by.provider.and.model.df404b')}
          icon="Activity"
        >
          <UsageTab />
        </ContentShell>
      );
    case 'computer-use':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Computer Use']}
          title="Computer Use"
          description={uiText('console.apps.the.agent.can.operate.through.computer.use.and.a39329')}
          icon="Lock"
        >
          <ComputerUseTab />
        </ContentShell>
      );
    case 'transcription':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', uiText('console.transcription.cd57aa')]}
          title={uiText('console.transcription.cd57aa')}
          description={uiText('console.configure.the.local.whisper.model.used.for.audio.and.9380fe')}
          icon="Mic"
        >
          <TranscriptionTab />
        </ContentShell>
      );
    case 'execution':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', uiText('console.execution.52a6ac')]}
          title={uiText('console.execution.and.recovery.5a379d')}
          description={uiText('console.control.what.happens.to.interrupted.tasks.when.lilka.restarts.0e617b')}
          icon="Activity"
        >
          <ExecutionRecoveryTab />
        </ContentShell>
      );
    case 'updates':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', uiText('console.updates.cfeb11')]}
          title={uiText('console.updates.cfeb11')}
          description={uiText('console.application.update.checks.downloads.and.installation.fb2557')}
          icon="Download"
        >
          <UpdatesTab />
        </ContentShell>
      );
  }
}
