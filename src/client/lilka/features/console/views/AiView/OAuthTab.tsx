import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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
      const { authUrl } = await initOAuth.mutateAsync(providerName);
      if (authWindow) authWindow.location.href = authUrl;
      else window.location.href = authUrl;
      await completeOAuth.mutateAsync(providerName);
    } catch {
      authWindow?.close();
    } finally {
      setConnectingProvider(null);
    }
  };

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

      {providers.data.map((provider) => {
        const connection = connections.data?.find((item) => item.providerName === `${provider.name}-account`);
        const isConnecting = connectingProvider === provider.name;
        return (
          <div
            key={provider.name}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '12px 14px',
              background: 'var(--lk-bg-2)',
              border: '1px solid var(--lk-border)',
              borderRadius: 'var(--lk-r-sm)',
              flexWrap: 'wrap',
            }}
          >
            <Icon name="User" size="sm" />
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>{provider.displayName}</div>
              {connection?.status === 'connected' && connection.userEmail ? (
                <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>Conectado como {connection.userEmail}</div>
              ) : connection?.status === 'requires_reauth' ? (
                <div style={{ fontSize: 10.5, color: 'var(--lk-err)' }}>Conexão expirada</div>
              ) : (
                <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>Nenhuma conta conectada</div>
              )}
            </div>
            {connection?.status === 'connected' ? (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Chip tone="ok">conectado</Chip>
                <Button variant="ghost" size="sm" disabled={disconnectOAuth.isPending} onClick={() => disconnectOAuth.mutate(connection.id)}>
                  Desconectar
                </Button>
              </div>
            ) : (
              <Button
                variant="primary"
                size="sm"
                disabled={isConnecting}
                onClick={() => void handleConnect(provider.name)}
                leftIcon={<Icon name="LogIn" size="sm" />}
              >
                {isConnecting ? 'Conectando...' : connection?.status === 'requires_reauth' ? 'Reconectar' : 'Conectar conta'}
              </Button>
            )}
          </div>
        );
      })}

      {completeOAuth.isError ? <InlineStatus tone="error">{completeOAuth.error?.message ?? 'Falha ao conectar conta.'}</InlineStatus> : null}
      {disconnectOAuth.isError ? <InlineStatus tone="error">{disconnectOAuth.error?.message ?? 'Falha ao desconectar conta.'}</InlineStatus> : null}
    </div>
  );
}
