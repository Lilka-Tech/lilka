import { useState } from 'react';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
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
  { id: 'transcription', label: 'Transcrição', icon: 'Mic' },
  { id: 'computer-use', label: 'Computer Use', icon: 'Lock' },
  { id: 'execution', label: 'Execução', icon: 'Activity' },
  { id: 'updates', label: 'Atualizações', icon: 'Download' },
];

export function AiView() {
  const [category, setCategory] = useState<AiCategory>('models');

  return (
    <WorkspaceShell>
      <ContextNav items={AI_CATEGORIES} activeId={category} onSelect={(id) => setCategory(id as AiCategory)} ariaLabel="Categorias AI" />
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
          description="Modelos configurados, sincronizados e suas capacidades."
          icon="Model"
        >
          <ModelsTab />
        </ContentShell>
      );
    case 'providers':
      return (
        <ContentShell breadcrumbs={['Console', 'AI', 'Providers']} title="Providers" description="Providers de AI configurados e sua autenticação." icon="Tool">
          <ProvidersTab />
        </ContentShell>
      );
    case 'oauth':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'OAuth']}
          title="OAuth"
          description="Conexões de conta para usar modelos incluídos em assinaturas."
          icon="Lock"
        >
          <OAuthTab />
        </ContentShell>
      );
    case 'usage':
      return (
        <ContentShell breadcrumbs={['Console', 'AI', 'Usage']} title="Usage" description="Consumo registrado por provider e modelo." icon="Activity">
          <UsageTab />
        </ContentShell>
      );
    case 'computer-use':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Computer Use']}
          title="Computer Use"
          description="Apps que o agente pode operar via Computer Use e permissões do sistema."
          icon="Lock"
        >
          <ComputerUseTab />
        </ContentShell>
      );
    case 'transcription':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Transcrição']}
          title="Transcrição"
          description="Configure o Whisper local usado em áudio e prompts de voz."
          icon="Mic"
        >
          <TranscriptionTab />
        </ContentShell>
      );
    case 'execution':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Execução']}
          title="Execução e recuperação"
          description="Controle o que acontece com tasks interrompidas quando o Lilka reinicia."
          icon="Activity"
        >
          <ExecutionRecoveryTab />
        </ContentShell>
      );
    case 'updates':
      return (
        <ContentShell
          breadcrumbs={['Console', 'AI', 'Atualizações']}
          title="Atualizações"
          description="Verificação, download e instalação do aplicativo."
          icon="Download"
        >
          <UpdatesTab />
        </ContentShell>
      );
  }
}
