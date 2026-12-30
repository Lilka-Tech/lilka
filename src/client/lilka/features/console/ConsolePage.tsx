import { lazy, type ReactNode, Suspense, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ConsolePage.module.css';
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
import { useConsoleIntelligenceInventory } from './hooks/useConsoleIntelligenceInventory';

// Load only the selected console section. MCP inventory must not wait for
// settings/model editors or compete with speculative catalog imports.
const loadAcpView = () =>
  import('./views/AcpView/AcpView.js').then((module) => ({
    default: module.AcpView,
  }));
const loadHooksView = () =>
  import('./views/HooksView/ConsoleHooksView.js').then((module) => ({
    default: module.ConsoleHooksView,
  }));
const loadIntelligenceCatalogView = () =>
  import('./views/IntelligenceCatalogView/index.js').then((module) => ({
    default: module.IntelligenceCatalogView,
  }));
const loadKnowledgeLabsView = () =>
  import('./views/KnowledgeLabsView/index.js').then((module) => ({
    default: module.KnowledgeLabsView,
  }));
const loadMcpView = () =>
  import('./views/McpView/McpView.js').then((module) => ({
    default: module.McpView,
  }));
const loadPluginsView = () =>
  import('./views/PluginsView/PluginsView.js').then((module) => ({
    default: module.PluginsView,
  }));
const loadToolsView = () =>
  import('./views/ToolsView/ConsoleToolsView.js').then((module) => ({
    default: module.ConsoleToolsView,
  }));

const OAuthTab = lazy(() =>
  import('./views/AiView/OAuthTab.js').then((module) => ({
    default: module.OAuthTab,
  })),
);
const ModelsTab = lazy(() =>
  import('./views/SettingsView/tabs/ModelsTab.js').then((module) => ({
    default: module.ModelsTab,
  })),
);
const ProvidersTab = lazy(() =>
  import('./views/SettingsView/tabs/ProvidersTab.js').then((module) => ({
    default: module.ProvidersTab,
  })),
);

const AcpView = lazy(loadAcpView);
const ConsoleHooksView = lazy(loadHooksView);
const IntelligenceCatalogView = lazy(loadIntelligenceCatalogView);
const KnowledgeLabsView = lazy(loadKnowledgeLabsView);
const McpView = lazy(loadMcpView);
const PluginsView = lazy(loadPluginsView);
const ConsoleToolsView = lazy(loadToolsView);

const STORAGE_KEY = 'lilka:consoleLocation:v2';

type CountableSectionId = 'agents' | 'lines' | 'commands' | 'skills' | 'tools' | 'hooks';

function isCountableSection(id: ConsoleSectionId): id is CountableSectionId {
  return id === 'agents' || id === 'lines' || id === 'commands' || id === 'skills' || id === 'tools' || id === 'hooks';
}

export function ConsolePage() {
  const { category, section } = useParams<{
    category?: string;
    section?: string;
  }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [newProviderTrigger, setNewProviderTrigger] = useState(0);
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

  if (!category && !section) return null;
  const retired = retiredConsoleDestination(location.pathname);
  if (retired !== location.pathname) return <Navigate to={retired} replace />;
  if (!resolved) return <Navigate to={legacyConsolePath(null)} replace />;

  return (
    <div className={styles.rootColumn}>
      <WorkspaceShell>
        <ContextNav
          items={resolved.category.sections.map((item) => ({
            id: item.id,
            label: item.label,
            icon: item.icon,
          }))}
          activeId={resolved.section.id}
          onSelect={(next) => navigate(consolePath(resolved.category.id, next as ConsoleSectionId))}
          ariaLabel={uiText('console.sections.of.01ac1a', {
            value0: resolved.category.label,
          })}
        />
        <Suspense
          fallback={
            <InlineStatus compact>
              {uiText('code.loading.b41988')} {resolved.section.label}…
            </InlineStatus>
          }
        >
          <ConsoleSection
            section={resolved.section.id}
            owner={resolved.section.owner}
            newProviderTrigger={newProviderTrigger}
            onRequestNewProvider={() => setNewProviderTrigger((n) => n + 1)}
          />
        </Suspense>
      </WorkspaceShell>
    </div>
  );
}

/**
 * Self-contained console surface with its own section state, for rendering
 * inline (e.g. inside the projects hub) without a separate route or the
 * titlebar category tabs. Collapses the former category + section levels into
 * a single grouped ContextNav with live counters.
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
  const [newProviderTrigger, setNewProviderTrigger] = useState(0);
  const { counts } = useConsoleIntelligenceInventory();
  const section = controlledSection ?? internalSection;
  const resolved = findConsoleSection(section) ?? findConsoleSection(DEFAULT_CONSOLE_LOCATION.section);

  const handleSelect = (next: ConsoleSectionId) => {
    onSectionChange?.(next);
    if (!controlledSection) setInternalSection(next);
  };

  if (!resolved) return null;

  return (
    <div className={styles.rootRow}>
      <ContextNav
        groups={CONSOLE_CATEGORIES.map((category) => ({
          id: category.id,
          label: category.label,
          items: category.sections.map((item) => {
            const count = isCountableSection(item.id) ? counts[item.id] : undefined;
            return {
              id: item.id,
              label: item.label,
              icon: item.icon,
              count,
              showZeroCount: count !== undefined,
            };
          }),
        }))}
        activeId={resolved.id}
        onSelect={(next) => handleSelect(next as ConsoleSectionId)}
        ariaLabel={uiText('components.console.categories.0188d3')}
        variant="explorer"
      />
      <Suspense
        fallback={
          <InlineStatus compact>
            {uiText('code.loading.b41988')} {resolved.label}…
          </InlineStatus>
        }
      >
        <ConsoleSection
          section={resolved.id}
          owner={resolved.owner}
          newProviderTrigger={newProviderTrigger}
          onRequestNewProvider={() => setNewProviderTrigger((n) => n + 1)}
        />
      </Suspense>
    </div>
  );
}

function ConsoleSection({
  section,
  owner,
  newProviderTrigger = 0,
  onRequestNewProvider,
}: {
  section: ConsoleSectionId;
  owner: 'runtime' | 'device';
  newProviderTrigger?: number;
  onRequestNewProvider?: () => void;
}): ReactNode {
  switch (section) {
    case 'overview':
      return <IntelligenceCatalogView readOnly section="overview" />;
    case 'agents':
      return <IntelligenceCatalogView readOnly section="agents" />;
    case 'lines':
      return <IntelligenceCatalogView readOnly section="lines" />;
    case 'commands':
      return <IntelligenceCatalogView readOnly section="commands" />;
    case 'skills':
      return <IntelligenceCatalogView readOnly section="skills" />;
    case 'tools':
      return <ConsoleToolsView />;
    case 'hooks':
      return <ConsoleHooksView />;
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
        <TechnicalContent title="Models" description={uiText('console.models.catalogDescription')} icon="Model" owner={owner} constrainWidth={false}>
          <ModelsTab />
        </TechnicalContent>
      );
    case 'providers':
      return (
        <TechnicalContent
          title="Providers"
          description={uiText('console.provider.endpoints.local.authentication.and.cost.policies.960638')}
          icon="Sliders"
          owner={owner}
          constrainWidth={false}
          extraHeaderActions={
            <button type="button" className="lk-btn lk-primary lk-sm" onClick={onRequestNewProvider} style={{ whiteSpace: 'nowrap' }}>
              + {uiText('providers.header.newCustomProvider')}
            </button>
          }
        >
          <ProvidersTab focusNewProviderSignal={newProviderTrigger} />
        </TechnicalContent>
      );
    case 'oauth':
      return (
        <TechnicalContent
          title="OAuth"
          description={uiText('console.account.connections.for.using.models.included.in.subscriptions.2bd33a')}
          icon="Lock"
          owner={owner}
          constrainWidth={false}
        >
          <OAuthTab />
        </TechnicalContent>
      );
  }
}

function TechnicalContent({
  title,
  description,
  icon,
  owner,
  constrainWidth = true,
  extraHeaderActions,
  children,
}: {
  title: string;
  description: string;
  icon: string;
  owner: 'runtime' | 'device';
  constrainWidth?: boolean;
  extraHeaderActions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <ContentShell
      breadcrumbs={['Console', title]}
      title={title}
      description={description}
      icon={icon}
      constrainWidth={constrainWidth}
      headerActions={
        <>
          <OwnershipChip owner={owner} />
          {extraHeaderActions}
        </>
      }
    >
      {children}
    </ContentShell>
  );
}
