import { lazy, type ReactNode, Suspense, useEffect } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { OwnershipChip } from './components/OwnershipChip';
import { type ConsoleSectionId, consolePath, findConsoleLocation, legacyConsolePath } from './console-navigation';
import { UsageTab } from './views/AiView/UsageTab';
import { GlobalBehaviorsView } from './views/IntelligenceCatalogView/GlobalBehaviorsView';
import { ComputerUseTab } from './views/SettingsView/tabs/ComputerUseTab';
import { ExecutionRecoveryTab } from './views/SettingsView/tabs/ExecutionRecoveryTab';
import { ModelsTab } from './views/SettingsView/tabs/ModelsTab';
import { ProvidersTab } from './views/SettingsView/tabs/ProvidersTab';
import { TranscriptionTab } from './views/SettingsView/tabs/TranscriptionTab';
import { UpdatesTab } from './views/SettingsView/tabs/UpdatesTab';

const AcpView = lazy(() => import('./views/AcpView/AcpView.js').then((module) => ({ default: module.AcpView })));
const IntelligenceCatalogView = lazy(() => import('./views/IntelligenceCatalogView/index.js').then((module) => ({ default: module.IntelligenceCatalogView })));
const KnowledgeLabsView = lazy(() => import('./views/KnowledgeLabsView/index.js').then((module) => ({ default: module.KnowledgeLabsView })));
const McpView = lazy(() => import('./views/McpView/McpView.js').then((module) => ({ default: module.McpView })));
const SkillsView = lazy(() => import('./views/SkillsView/index.js').then((module) => ({ default: module.SkillsView })));
const PluginsView = lazy(() => import('./views/PluginsView/PluginsView.js').then((module) => ({ default: module.PluginsView })));

const STORAGE_KEY = 'lilka:consoleLocation:v2';

export function ConsolePage() {
  const { category, section } = useParams<{ category?: string; section?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const resolved = findConsoleLocation(category, section);

  useEffect(() => {
    if (category || section) return;
    const legacyNav = new URLSearchParams(location.search).get('nav');
    let destination = legacyConsolePath(legacyNav);
    if (!legacyNav) {
      try {
        destination = localStorage.getItem(STORAGE_KEY) || legacyConsolePath(localStorage.getItem('lilka:consoleNav'));
      } catch {
        // Storage is optional.
      }
    }
    navigate(destination, { replace: true });
  }, [category, location.search, navigate, section]);

  useEffect(() => {
    if (!resolved) return;
    try {
      localStorage.setItem(STORAGE_KEY, consolePath(resolved.category.id, resolved.section.id));
    } catch {
      // Storage is optional.
    }
  }, [resolved]);

  if (!category && !section) return null;
  if (!resolved) return <Navigate to={legacyConsolePath(null)} replace />;

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <WorkspaceShell>
        <ContextNav
          items={resolved.category.sections.map((item) => ({ id: item.id, label: item.label, icon: item.icon }))}
          activeId={resolved.section.id}
          onSelect={(next) => navigate(consolePath(resolved.category.id, next as ConsoleSectionId))}
          ariaLabel={`Seções de ${resolved.category.label}`}
        />
        <Suspense fallback={<InlineStatus compact>Carregando {resolved.section.label}…</InlineStatus>}>
          <ConsoleSection section={resolved.section.id} owner={resolved.section.owner} />
        </Suspense>
      </WorkspaceShell>
    </div>
  );
}

function ConsoleSection({ section, owner }: { section: ConsoleSectionId; owner: 'runtime' | 'device' }): ReactNode {
  switch (section) {
    case 'catalog':
      return <IntelligenceCatalogView readOnly />;
    case 'knowledge':
      return <KnowledgeLabsView readOnly />;
    case 'memory':
      return <RuntimeMemoryOverview />;
    case 'behaviors':
      return <GlobalBehaviorsView />;
    case 'skills':
      return <SkillsView />;
    case 'plugins':
      return <PluginsView />;
    case 'mcp':
      return <McpView />;
    case 'acp':
      return <AcpView />;
    case 'models':
      return (
        <TechnicalContent title="Models" description="Modelos disponíveis para todos os agentes desta instalação." icon="Model" owner={owner}>
          <ModelsTab />
        </TechnicalContent>
      );
    case 'providers':
      return (
        <TechnicalContent title="Providers" description="Endpoints, autenticação local e política de custo dos providers." icon="Tool" owner={owner}>
          <ProvidersTab />
        </TechnicalContent>
      );
    case 'usage':
      return (
        <TechnicalContent title="Uso e custos" description="Telemetria agregada desta instalação, não atribuída a uma pessoa." icon="Activity" owner={owner}>
          <UsageTab />
        </TechnicalContent>
      );
    case 'computer-use':
      return (
        <TechnicalContent title="Computer Use" description="Permissões de aplicativos armazenadas somente neste dispositivo." icon="Lock" owner={owner}>
          <ComputerUseTab />
        </TechnicalContent>
      );
    case 'transcription':
      return (
        <TechnicalContent title="Runtime de transcrição" description="Modelo Whisper e dependências instaladas neste dispositivo." icon="Mic" owner={owner}>
          <TranscriptionTab />
        </TechnicalContent>
      );
    case 'execution':
      return (
        <TechnicalContent
          title="Execução e recuperação"
          description="Comportamento de retomada e limites aplicados por esta instalação."
          icon="Activity"
          owner={owner}
        >
          <ExecutionRecoveryTab />
        </TechnicalContent>
      );
    case 'updates':
      return (
        <TechnicalContent title="Atualizações" description="Versão e atualização do aplicativo instalado." icon="Download" owner={owner}>
          <UpdatesTab />
        </TechnicalContent>
      );
  }
}

function TechnicalContent({
  title,
  description,
  icon,
  owner,
  children,
}: {
  title: string;
  description: string;
  icon: string;
  owner: 'runtime' | 'device';
  children: ReactNode;
}) {
  return (
    <ContentShell breadcrumbs={['Console', title]} title={title} description={description} icon={icon} headerActions={<OwnershipChip owner={owner} />}>
      {children}
    </ContentShell>
  );
}

function RuntimeMemoryOverview() {
  return (
    <ContentShell
      breadcrumbs={['Console', 'Inteligência', 'Memory']}
      title="Memory runtime"
      description="Estado global do mecanismo de memória. Memória privada vive nas configurações pessoais; memória de projeto vive no Harness."
      icon="Brain"
      headerActions={<OwnershipChip owner="runtime" />}
    >
      <InlineStatus compact>Memory Extraction é controlado em Comportamentos. Nenhuma memória pessoal ou de projeto é editada nesta tela.</InlineStatus>
    </ContentShell>
  );
}
