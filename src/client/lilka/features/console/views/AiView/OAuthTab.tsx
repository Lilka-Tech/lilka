import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { trpc } from '@/client/lilka/service';

export function OAuthTab() {
  const utils = trpc.useUtils();
  const providers = trpc.oAuthConnectionRouter.oauthSupportedProviders.useQuery();
  const connections = trpc.oAuthConnectionRouter.oauthConnections.useQuery();
  const initOAuth = trpc.oAuthConnectionRouter.initOAuthFlow.useMutation();
  const completeOAuth = trpc.oAuthConnectionRouter.completeOAuthFlow.useMutation({
    onSuccess: () => {
      void utils.oAuthConnectionRouter.oauthConnections.invalidate();
      void utils.modelRouter.queryModels.invalidate();
    },
  });
  const disconnectOAuth = trpc.oAuthConnectionRouter.disconnectOAuth.useMutation({
    onSuccess: () => {
      void utils.oAuthConnectionRouter.oauthConnections.invalidate();
      void utils.modelRouter.queryModels.invalidate();
    },
  });
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);

  const handleConnect = async (providerName: string) => {
    setConnectingProvider(providerName);
    const authWindow = window.open('about:blank', '_blank');
    try {
      const { authUrl, externalBrowserOpened } = await initOAuth.mutateAsync(providerName);
      if (authUrl && authWindow) authWindow.location.href = authUrl;
      else if (authUrl) window.location.href = authUrl;
      else if (externalBrowserOpened) authWindow?.close();
      await completeOAuth.mutateAsync(providerName);
    } catch {
      authWindow?.close();
    } finally {
      setConnectingProvider(null);
    }
  };

  const gridItems = (providers.data ?? []).map((provider): ConsoleCatalogGridItem => {
    const connection = connections.data?.find((item) => item.providerName === `${provider.name}-account`);
    const isConnecting = connectingProvider === provider.name;
    const connected = connection?.status === 'connected';
    const requiresReauth = connection?.status === 'requires_reauth';
    const unavailable = connection?.status === 'subscription_unavailable';
    const runtimeError = connection?.status === 'runtime_error';

    return {
      id: provider.name,
      name: provider.displayName,
      description:
        connected && (connection?.userEmail || connection?.userName)
          ? `Conectado como ${connection.userEmail ?? connection.userName}`
          : requiresReauth
            ? 'Autenticação necessária'
            : unavailable
              ? 'Assinatura Copilot indisponível'
              : runtimeError
                ? 'Runtime oficial indisponível'
                : 'Nenhuma conta conectada',
      icon: 'User',
      badges: connected ? <Chip tone="ok">conectado</Chip> : requiresReauth || unavailable || runtimeError ? <Chip tone="default">atenção</Chip> : undefined,
      footer: connected ? (
        <Button variant="ghost" size="sm" disabled={disconnectOAuth.isPending} onClick={() => disconnectOAuth.mutate(connection.id)}>
          Desconectar
        </Button>
      ) : (
        <Button
          variant="primary"
          size="sm"
          disabled={isConnecting}
          onClick={() => void handleConnect(provider.name)}
          leftIcon={<Icon name="LogIn" size="sm" />}
        >
          {isConnecting ? 'Conectando...' : requiresReauth ? 'Reconectar' : 'Conectar conta'}
        </Button>
      ),
    };
  });

  if (providers.isLoading || connections.isLoading) return <InlineStatus compact>Carregando conexões OAuth.</InlineStatus>;
  if (providers.isError || connections.isError) {
    return <InlineStatus tone="error">Não foi possível carregar as conexões OAuth. {providers.error?.message ?? connections.error?.message}</InlineStatus>;
  }
  if (!providers.data?.length) {
    return (
      <EmptyState
        icon="Lock"
        title="Nenhum provider OAuth disponível"
        description="Providers compatíveis aparecerão aqui quando forem habilitados."
        density="inline"
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Conectar via assinatura</div>
        <div style={{ fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>
          Use os modelos incluídos na sua assinatura. As conexões e renovações ficam centralizadas nesta seção.
        </div>
      </div>

      <ConsoleCatalogGrid items={gridItems} searchPlaceholder="Buscar providers OAuth..." ariaLabel="Providers OAuth" />

      {completeOAuth.isError ? <InlineStatus tone="error">{completeOAuth.error?.message ?? 'Falha ao conectar conta.'}</InlineStatus> : null}
      {disconnectOAuth.isError ? <InlineStatus tone="error">{disconnectOAuth.error?.message ?? 'Falha ao desconectar conta.'}</InlineStatus> : null}
    </div>
  );
}
