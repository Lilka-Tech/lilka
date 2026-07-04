import { type CSSProperties, useCallback, useMemo, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { trpc } from '@/client/lilka/service';
import { AddConnectorModal, type ProviderInfo } from './AddConnectorModal';
import { ConnectorCard, type ConnectorStatus } from './ConnectorCard';

const TOOL_COUNTS: Record<string, number> = {
  notion: 6,
  gmail: 6,
  slack: 7,
  whatsapp: 4,
  outlook: 4,
  teams: 3,
  trello: 5,
  jira: 4,
  asana: 4,
};

/* ── Styles ──────────────────────────────────────────────────── */

const rootStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  background: 'var(--lk-bg)',
  fontFamily: 'var(--lk-ff)',
};

const headerStyle: CSSProperties = {
  height: 52,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0 16px',
  background: 'var(--lk-bg-2)',
  borderBottom: '1px solid var(--lk-border)',
};

const titleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 600,
  color: 'var(--lk-fg)',
  lineHeight: 1.3,
};

const addBtnStyle: CSSProperties = {
  width: 28,
  height: 28,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'var(--lk-accent)',
  color: '#fff',
  border: 'none',
  borderRadius: 'var(--lk-r-sm)',
  cursor: 'pointer',
};

const bodyStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const emptyStyle: CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  color: 'var(--lk-fg-3)',
  fontSize: 13,
  textAlign: 'center',
  padding: 32,
};

const emptyTitleStyle: CSSProperties = {
  fontSize: 14,
  fontWeight: 500,
  color: 'var(--lk-fg-2)',
};

/* ── Default provider list (fallback when query not yet wired) ── */

const DEFAULT_PROVIDERS: ProviderInfo[] = [
  { slug: 'notion', category: 'Produtividade', authMethod: 'OAuth' },
  { slug: 'gmail', category: 'E-mail', authMethod: 'OAuth' },
  { slug: 'slack', category: 'Comunicação', authMethod: 'OAuth' },
  { slug: 'whatsapp', category: 'Comunicação', authMethod: 'Browser' },
  { slug: 'jira', category: 'Projetos', authMethod: 'OAuth' },
  { slug: 'asana', category: 'Projetos', authMethod: 'OAuth' },
  { slug: 'teams', category: 'Comunicação', authMethod: 'OAuth' },
  { slug: 'outlook', category: 'E-mail', authMethod: 'OAuth' },
  { slug: 'github', category: 'Código', authMethod: 'OAuth' },
  { slug: 'linear', category: 'Projetos', authMethod: 'OAuth' },
  { slug: 'discord', category: 'Comunicação', authMethod: 'OAuth' },
];

type ProviderMeta = {
  slug: string;
  category?: string;
  authMethod?: string;
  authMethods?: string[];
};

function formatAuthMethod(provider: ProviderMeta): string {
  const methods = provider.authMethods ?? (provider.authMethod ? [provider.authMethod] : []);
  if (methods.includes('browser_session')) return 'Browser';
  if (methods.includes('api_key')) return 'API Key';
  if (methods.includes('oauth')) return 'OAuth';
  return provider.authMethod ?? 'OAuth';
}

export function ConnectorsPage() {
  const [modalOpen, setModalOpen] = useState(false);

  const { data: providers } = trpc.connectorRouter.listProviders.useQuery();
  const { data: connections, refetch } = trpc.connectorRouter.listConnections.useQuery();
  const { data: browseSessions = [] } = trpc.browseSessionRouter.queryBrowseSessions.useQuery();
  const testMutation = trpc.connectorRouter.testConnection.useMutation();
  const deleteMutation = trpc.connectorRouter.deleteConnection.useMutation();
  const createMutation = trpc.connectorRouter.createConnection.useMutation();

  const providerList: ProviderInfo[] = useMemo(() => {
    if (providers && Array.isArray(providers)) {
      return providers.map((p: ProviderMeta) => ({
        slug: p.slug,
        category: p.category ?? '',
        authMethod: formatAuthMethod(p),
      }));
    }
    return DEFAULT_PROVIDERS;
  }, [providers]);

  const connectionList = useMemo(() => {
    if (!connections || !Array.isArray(connections)) return [];
    return connections as Array<{
      id: string;
      providerSlug: string;
      displayName: string;
      status: ConnectorStatus;
      accountLabel?: string;
      createdAt: string;
    }>;
  }, [connections]);

  const handleTest = useCallback(
    (id: string) => {
      testMutation.mutate({ id });
    },
    [testMutation],
  );

  const handleDisconnect = useCallback(
    (id: string) => {
      deleteMutation.mutate({ id }, { onSuccess: () => void refetch() });
    },
    [deleteMutation, refetch],
  );

  const handleConnect = useCallback(
    (slug: string, browseSessionId?: string) => {
      setModalOpen(false);
      const authMethod = slug === 'whatsapp' ? 'browser_session' : slug === 'trello' ? 'api_key' : 'oauth';
      const capitalized = slug.charAt(0).toUpperCase() + slug.slice(1);
      const displayName = `Conexão ${capitalized}`;
      createMutation.mutate(
        { providerSlug: slug, displayName, authMethod, providerConfig: browseSessionId ? { browseSessionId } : undefined },
        { onSuccess: () => void refetch() },
      );
    },
    [createMutation, refetch],
  );

  const hasConnections = connectionList.length > 0;

  return (
    <div style={rootStyle}>
      <header style={headerStyle}>
        <span style={titleStyle}>Conectores de Serviço</span>
        <button type="button" style={addBtnStyle} onClick={() => setModalOpen(true)} aria-label="Adicionar conector">
          <Icon name="Plus" size="sm" />
        </button>
      </header>

      <div style={bodyStyle}>
        {hasConnections ? (
          connectionList.map((conn) => (
            <ConnectorCard
              key={conn.id}
              id={conn.id}
              providerSlug={conn.providerSlug}
              displayName={conn.displayName}
              status={conn.status}
              accountLabel={conn.accountLabel}
              toolCount={TOOL_COUNTS[conn.providerSlug] ?? 0}
              createdAt={conn.createdAt}
              onTest={handleTest}
              onDisconnect={handleDisconnect}
            />
          ))
        ) : (
          <div style={emptyStyle}>
            <Icon name="Web" size="lg" />
            <span style={emptyTitleStyle}>Nenhum conector ativo</span>
            <span>Conecte serviços externos para que agentes acessem suas ferramentas.</span>
          </div>
        )}
      </div>

      <AddConnectorModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onConnect={handleConnect}
        providers={providerList}
        browseSessions={browseSessions}
      />
    </div>
  );
}
