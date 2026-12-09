import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Text } from '@/client/lilka/components/ui/text';
import { hasAnyConfiguredProvider } from '@/client/lilka/features/account/provider-setup';
import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { ActiveProjectWorkProvider } from '@/client/lilka/features/projects/contexts/ActiveProjectWorkContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { HomeProjectCatalog } from './HomeProjectCatalog';
import { HomeProviderSetup } from './HomeProviderSetup';

const pageStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 };
const spacerStyle: CSSProperties = { flex: 1 };
const chatStyle: CSSProperties = { flex: 1, minHeight: 0 };
const stripStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
  padding: '10px 16px',
  borderBottom: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg-1)',
};
const projectLinkStyle: CSSProperties = {
  fontSize: 12,
  padding: '4px 10px',
  borderRadius: 999,
  border: '1px solid var(--lk-divider)',
  color: 'var(--lk-fg-2)',
  textDecoration: 'none',
  whiteSpace: 'nowrap',
};
/**
 * Home is the global profile surface: it chats with the default agent over
 * `~/.agents` and never acts as a project. Provider setup is offered inline
 * before the first message instead of redirecting away.
 */
export function HomePage() {
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const projects = trpc.projectRouter.queryProjects.useQuery();
  const catalog = trpc.projectRouter.readProjectsCatalog.useQuery();
  const configured = hasAnyConfiguredProvider(providers.data ?? []);
  const catalogProjects = catalog.data?.projects ?? [];
  const visibleProjects = (
    catalogProjects.length > 0
      ? catalogProjects
      : (projects.data ?? []).map((project) => ({
          id: project.id as string | undefined,
          name: project.name,
          path: project.localFolderPath ?? '',
          subprojects: [] as string[],
        }))
  ).slice(0, 6);
  return (
    <ActiveProjectWorkProvider activeSurface={null}>
      <div style={pageStyle}>
        <div style={stripStyle}>
          <Text as="span" size={12} weight={600}>
            {uiText('home.title')}
          </Text>
          <Text as="span" size={11} tone="muted">
            {uiText('home.agent.hint')}
          </Text>
          <div style={spacerStyle} />
          <HomeProjectCatalog projects={visibleProjects} />
          <Link to="/projects" style={projectLinkStyle}>
            {uiText('home.projects.open')}
          </Link>
        </div>
        {!configured && <HomeProviderSetup />}
        <div style={chatStyle}>
          <ChatPage />
        </div>
      </div>
    </ActiveProjectWorkProvider>
  );
}
