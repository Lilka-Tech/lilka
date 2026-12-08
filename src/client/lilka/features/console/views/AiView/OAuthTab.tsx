import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

export function OAuthTab() {
  const utils = trpc.useUtils();
  const providers = trpc.oAuthConnectionRouter.oauthSupportedProviders.useQuery();
  const connections = trpc.oAuthConnectionRouter.oauthConnections.useQuery();
  const cancelOAuth = trpc.oAuthConnectionRouter.cancelOAuthFlow.useMutation();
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
  const mounted = useRef(true);
  const attempt = useRef(0);
  const cancellation = useRef<(() => void) | null>(null);
  cancellation.current = connectingProvider === 'openai' ? () => cancelOAuth.mutate('openai') : null;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      attempt.current += 1;
      cancellation.current?.();
    };
  }, []);

  const handleConnect = async (providerName: string) => {
    const generation = ++attempt.current;
    setConnectingProvider(providerName);
    const authWindow = window.open('about:blank', '_blank');
    try {
      const { authUrl, externalBrowserOpened } = await initOAuth.mutateAsync(providerName);
      if (!mounted.current || generation !== attempt.current) {
        if (providerName === 'openai') cancelOAuth.mutate(providerName);
        authWindow?.close();
        return;
      }
      if (authUrl && authWindow) authWindow.location.href = authUrl;
      else if (authUrl) window.location.href = authUrl;
      else if (externalBrowserOpened) authWindow?.close();
      await completeOAuth.mutateAsync(providerName);
    } catch {
      authWindow?.close();
    } finally {
      if (mounted.current) setConnectingProvider(null);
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
      name:
        provider.name === 'openai'
          ? uiText('oauth.provider.openai')
          : provider.name === 'github-copilot'
            ? uiText('oauth.provider.githubCopilot')
            : provider.displayName,
      description:
        connected && (connection?.userEmail || connection?.userName)
          ? uiText('console.connected.as.ee32cf', {
              value0: connection.userEmail ?? connection.userName ?? '',
            })
          : requiresReauth
            ? uiText('console.authentication.required.4b3b93')
            : unavailable
              ? uiText('console.copilot.subscription.unavailable.89e07a')
              : runtimeError
                ? uiText('console.official.runtime.unavailable.01048e')
                : uiText('console.no.connected.accounts.e2670a'),
      icon: 'User',
      badges: connected ? (
        <Chip tone="ok">{uiText('components.connected.f66a28')}</Chip>
      ) : requiresReauth || unavailable || runtimeError ? (
        <Chip tone="default">{uiText('console.attention.df97e7')}</Chip>
      ) : undefined,
      footer:
        isConnecting && provider.name === 'openai' ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={cancelOAuth.isPending}
            onClick={() => {
              attempt.current += 1;
              cancelOAuth.mutate(provider.name);
            }}
          >
            {uiText('common.cancel')}
          </Button>
        ) : connected ? (
          <>
            {provider.name === 'openai' ? (
              <Button variant="ghost" size="sm" disabled={!!connectingProvider} onClick={() => void handleConnect(provider.name)}>
                {uiText('oauth.replaceAccount')}
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" disabled={disconnectOAuth.isPending} onClick={() => disconnectOAuth.mutate(connection.id)}>
              {uiText('console.disconnect.f2bfd8')}
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            size="sm"
            disabled={!!connectingProvider}
            onClick={() => void handleConnect(provider.name)}
            leftIcon={<Icon name="LogIn" size="sm" />}
          >
            {isConnecting
              ? uiText('components.connecting.4c5412')
              : requiresReauth
                ? uiText('components.reconnect.64d04a')
                : uiText('console.connect.account.613cce')}
          </Button>
        ),
    };
  });

  const isLoading = providers.isLoading || connections.isLoading;

  if (!isLoading && (providers.isError || connections.isError)) {
    return (
      <InlineStatus tone="error">
        {uiText('console.could.not.load.oauth.connections.8bd210')} {providers.error?.message ?? connections.error?.message}
      </InlineStatus>
    );
  }
  if (!isLoading && !providers.data?.length) {
    return (
      <EmptyState
        icon="Lock"
        title={uiText('console.no.oauth.providers.available.fd0e60')}
        description={uiText('console.compatible.providers.will.appear.here.when.enabled.3907d8')}
        density="inline"
      />
    );
  }

  return (
    <Stack gap={12}>
      <div>
        <Text as="div" size={13} weight={600}>
          {uiText('console.connect.with.subscription.858670')}
        </Text>
        <Text as="div" tone="muted" leading={1.45} size={11}>
          {uiText('console.use.the.models.included.in.your.subscription.connections.and.7d02c9')}
        </Text>
      </div>

      <ConsoleCatalogGrid
        items={gridItems}
        isLoading={isLoading}
        loadingSkeletonCount={4}
        searchPlaceholder={uiText('console.search.oauth.providers.5fd047')}
        ariaLabel={uiText('components.oauth.providers.e38ffb')}
      />

      {completeOAuth.isError ? (
        <InlineStatus tone="error">{completeOAuth.error?.message ?? uiText('console.could.not.connect.the.account.b7e283')}</InlineStatus>
      ) : null}
      {disconnectOAuth.isError ? (
        <InlineStatus tone="error">{disconnectOAuth.error?.message ?? uiText('console.could.not.disconnect.the.account.469399')}</InlineStatus>
      ) : null}
    </Stack>
  );
}
