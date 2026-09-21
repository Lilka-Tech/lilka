import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { onIdle } from '@/client/lilka/lib/routePrefetch';
import { OwnershipChip } from './components/OwnershipChip';
import {
  CONSOLE_CATEGORIES,
  type ConsoleSectionId,
  consolePath,
  DEFAULT_CONSOLE_LOCATION,
  findConsoleLocation,
  findConsoleSection,
  legacyConsolePath,
  retiredConsoleDestination,
} from './console-navigation';
import { OAuthTab } from './views/AiView/OAuthTab';
import { UsageTab } from './views/AiView/UsageTab';
import { ComputerUseTab } from './views/SettingsView/tabs/ComputerUseTab';
import { ExecutionRecoveryTab } from './views/SettingsView/tabs/ExecutionRecoveryTab';
import { LayaPlaygroundTab } from './views/SettingsView/tabs/LayaPlaygroundTab';
import { ModelsTab } from './views/SettingsView/tabs/ModelsTab';
import { ProvidersTab } from './views/SettingsView/tabs/ProvidersTab';
import { TranscriptionTab } from './views/SettingsView/tabs/TranscriptionTab';
import { UpdatesTab } from './views/SettingsView/tabs/UpdatesTab';

// Named import factories shared between lazy() and the idle prefetch below, so
// the two resolve the same module request (bundler dedupes). Warming these on
// idle removes the per-tab chunk download when switching Console sections.
const loadAcpView = () => import('./views/AcpView/AcpView.js').then((module) => ({ default: module.AcpView }));
const loadIntelligenceCatalogView = () => import('./views/IntelligenceCatalogView/index.js').then((module) => ({ default: module.IntelligenceCatalogView }));
const loadKnowledgeLabsView = () => import('./views/KnowledgeLabsView/index.js').then((module) => ({ default: module.KnowledgeLabsView }));
const loadMcpView = () => import('./views/McpView/McpView.js').then((module) => ({ default: module.McpView }));
const loadPluginsView = () => import('./views/PluginsView/PluginsView.js').then((module) => ({ default: module.PluginsView }));

const CONSOLE_VIEW_LOADERS = [loadAcpView, loadIntelligenceCatalogView, loadKnowledgeLabsView, loadMcpView, loadPluginsView];

const AcpView = lazy(loadAcpView);
const IntelligenceCatalogView = lazy(loadIntelligenceCatalogView);
const KnowledgeLabsView = lazy(loadKnowledgeLabsView);
const McpView = lazy(loadMcpView);
const PluginsView = lazy(loadPluginsView);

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
    navigate(retiredConsoleDestination(destination), { replace: true });
  }, [category, location.search, navigate, section]);

  useEffect(() => {
    if (!resolved) return;
    try {
      localStorage.setItem(STORAGE_KEY, consolePath(resolved.category.id, resolved.section.id));
    } catch {
      // Storage is optional.
    }
  }, [resolved]);

  // Warm sibling Console view chunks during idle so switching sections does not
  // pay a per-tab chunk download. Idempotent and failure-tolerant.
  useEffect(() => {
    const handle = onIdle(() => {
      for (const load of CONSOLE_VIEW_LOADERS) void load().catch(() => {});
    });
    return () => handle.cancel();
  }, []);

  if (!category && !section) return null;
  const retired = retiredConsoleDestination(location.pathname);
  if (retired !== location.pathname) return <Navigate to={retired} replace />;
  if (!resolved) return <Navigate to={legacyConsolePath(null)} replace />;

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <WorkspaceShell>
        <ContextNav
          items={resolved.category.sections.map((item) => ({ id: item.id, label: item.label, icon: item.icon }))}
          activeId={resolved.section.id}
          onSelect={(next) => navigate(consolePath(resolved.category.id, next as ConsoleSectionId))}
          ariaLabel={uiText('console.sections.of.01ac1a', { value0: resolved.category.label })}
        />
        <Suspense
          fallback={
            <InlineStatus compact>
              {uiText('code.loading.b41988')} {resolved.section.label}…
            </InlineStatus>
          }
        >
          <ConsoleSection section={resolved.section.id} owner={resolved.section.owner} />
        </Suspense>
      </WorkspaceShell>
    </div>
  );
}

/**
 * Self-contained console surface with its own section state, for rendering
 * inline (e.g. inside the projects hub) without a separate route or the
 * titlebar category tabs. Collapses the former category + section levels into
 * a single grouped ContextNav.
 */
export function ConsoleContent({
  section: controlledSection,
  onSectionChange,
  initialSection = DEFAULT_CONSOLE_LOCATION.section,
}: {
  section?: ConsoleSectionId;
  onSectionChange?: (section: ConsoleSectionId) => void;
  initialSection?: ConsoleSectionId;
}) {
  const [internalSection, setInternalSection] = useState<ConsoleSectionId>(initialSection);
  const section = controlledSection ?? internalSection;
  const resolved = findConsoleSection(section) ?? findConsoleSection(DEFAULT_CONSOLE_LOCATION.section);

  const handleSelect = (next: ConsoleSectionId) => {
    onSectionChange?.(next);
    if (!controlledSection) setInternalSection(next);
  };

  // Warm sibling Console view chunks during idle so switching sections does not
  // pay a per-tab chunk download. Idempotent and failure-tolerant.
  useEffect(() => {
    const handle = onIdle(() => {
      for (const load of CONSOLE_VIEW_LOADERS) void load().catch(() => {});
    });
    return () => handle.cancel();
  }, []);

  if (!resolved) return null;

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'row', overflow: 'hidden' }}>
      <ContextNav
        groups={CONSOLE_CATEGORIES.map((category) => ({
          id: category.id,
          label: category.label,
          items: category.sections.map((item) => ({ id: item.id, label: item.label, icon: item.icon })),
        }))}
        activeId={resolved.id}
        onSelect={(next) => handleSelect(next as ConsoleSectionId)}
        ariaLabel={uiText('components.console.categories.0188d3')}
      />
      <Suspense
        fallback={
          <InlineStatus compact>
            {uiText('code.loading.b41988')} {resolved.label}…
          </InlineStatus>
        }
      >
        <ConsoleSection section={resolved.id} owner={resolved.owner} />
      </Suspense>
    </div>
  );
}

function ConsoleSection({ section, owner }: { section: ConsoleSectionId; owner: 'runtime' | 'device' }): ReactNode {
  switch (section) {
    case 'catalog':
      return <IntelligenceCatalogView readOnly />;
    case 'knowledge':
      return <KnowledgeLabsView readOnly />;
    case 'plugins':
      return <PluginsView />;
    case 'mcp':
      return <McpView />;
    case 'acp':
      return <AcpView />;
    case 'models':
      return (
        <TechnicalContent title="Models" description={uiText('console.models.available.to.all.agents.in.this.installation.600207')} icon="Model" owner={owner}>
          <ModelsTab />
        </TechnicalContent>
      );
    case 'providers':
      return (
        <TechnicalContent
          title="Providers"
          description={uiText('console.provider.endpoints.local.authentication.and.cost.policies.960638')}
          icon="Tool"
          owner={owner}
        >
          <ProvidersTab />
        </TechnicalContent>
      );
    case 'laya':
      return (
        <TechnicalContent
          title="Laya playground"
          description="Start or inspect the shared local runtime and validate typed System 1 decisions."
          icon="Activity"
          owner={owner}
        >
          <LayaPlaygroundTab />
        </TechnicalContent>
      );
    case 'oauth':
      return (
        <TechnicalContent
          title="OAuth"
          description={uiText('console.account.connections.for.using.models.included.in.subscriptions.2bd33a')}
          icon="Lock"
          owner={owner}
        >
          <OAuthTab />
        </TechnicalContent>
      );
    case 'usage':
      return (
        <TechnicalContent
          title={uiText('components.usage.and.costs.5fc88f')}
          description={uiText('console.aggregated.telemetry.for.this.installation.not.attributed.to.an.e758c2')}
          icon="Activity"
          owner={owner}
        >
          <UsageTab />
        </TechnicalContent>
      );
    case 'computer-use':
      return (
        <TechnicalContent
          title="Computer Use"
          description={uiText('console.application.permissions.stored.only.on.this.device.0045bb')}
          icon="Lock"
          owner={owner}
        >
          <ComputerUseTab />
        </TechnicalContent>
      );
    case 'transcription':
      return (
        <TechnicalContent
          title={uiText('console.transcription.runtime.43e4ff')}
          description={uiText('console.whisper.model.and.dependencies.installed.on.this.device.87794d')}
          icon="Mic"
          owner={owner}
        >
          <TranscriptionTab />
        </TechnicalContent>
      );
    case 'execution':
      return (
        <TechnicalContent
          title={uiText('console.execution.and.recovery.5a379d')}
          description={uiText('console.resume.behavior.and.limits.applied.by.this.installation.d9371e')}
          icon="Activity"
          owner={owner}
        >
          <ExecutionRecoveryTab />
        </TechnicalContent>
      );
    case 'updates':
      return (
        <TechnicalContent
          title={uiText('console.updates.cfeb11')}
          description={uiText('console.installed.application.version.and.updates.9a0a8b')}
          icon="Download"
          owner={owner}
        >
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
