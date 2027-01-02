import { useEffect, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { ProviderBrandIcon } from '@/client/lilka/features/console/components/ProviderBrandIcon';
import frame from '@/client/lilka/features/console/consolePageFrame.module.css';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type ConnectAttemptOptions = {
  mode?: 'add' | 'replace';
  replaceConnectionId?: string;
};

const NOOP_OAUTH_MUTATION = () => ({
  mutate: () => undefined,
  mutateAsync: async () => undefined,
  isPending: false,
});

export function OAuthTab() {
  const utils = trpc.useUtils();
  const providers = trpc.oAuthConnectionRouter.oauthSupportedProviders.useQuery();
  const connections = trpc.oAuthConnectionRouter.oauthConnections.useQuery();
  const cancelOAuth = trpc.oAuthConnectionRouter.cancelOAuthFlow.useMutation();
  const initOAuth = trpc.oAuthConnectionRouter.initOAuthFlow.useMutation();
  const completeOAuth = trpc.oAuthConnectionRouter.completeOAuthFlow.useMutation({
    onSuccess: () => {
      void utils.oAuthConnectionRouter.oauthConnections.invalidate();
      void utils.providerRouter?.queryProviders?.invalidate();
      void utils.modelRouter.queryModels.invalidate();
    },
  });
  const disconnectOAuth = trpc.oAuthConnectionRouter.disconnectOAuth.useMutation({
    onSuccess: () => {
      void utils.oAuthConnectionRouter.oauthConnections.invalidate();
      void utils.providerRouter?.queryProviders?.invalidate();
      void utils.modelRouter.queryModels.invalidate();
    },
  });
  const useUpdateLabelMutation = trpc.oAuthConnectionRouter.updateOAuthConnectionLabel?.useMutation ?? NOOP_OAUTH_MUTATION;
  const updateLabel = useUpdateLabelMutation({
    onSuccess: () => {
      void utils.oAuthConnectionRouter.oauthConnections.invalidate();
      void utils.providerRouter?.queryProviders?.invalidate();
    },
  });
  const useSetDefaultMutation = trpc.oAuthConnectionRouter.setDefaultOAuthConnection?.useMutation ?? NOOP_OAUTH_MUTATION;
  const setDefault = useSetDefaultMutation({
    onSuccess: () => {
      void utils.oAuthConnectionRouter.oauthConnections.invalidate();
      void utils.providerRouter?.queryProviders?.invalidate();
    },
  });

  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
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

  const handleConnect = async (providerName: string, options?: ConnectAttemptOptions) => {
    const generation = ++attempt.current;
    setConnectingProvider(providerName);
    const authWindow = window.open('about:blank', '_blank');
    try {
      const payload =
        options?.mode || options?.replaceConnectionId
          ? {
              providerName,
              ...(options.mode ? { mode: options.mode } : {}),
              ...(options.replaceConnectionId ? { replaceConnectionId: options.replaceConnectionId } : {}),
            }
          : providerName;
      const { authUrl, externalBrowserOpened } = await initOAuth.mutateAsync(payload);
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

  const handleSaveLabel = async (connectionId: string) => {
    await updateLabel.mutateAsync({ connectionId, label: labelDraft.trim() || null });
    setEditingLabelId(null);
    setLabelDraft('');
  };

  const gridItems: ConsoleCatalogGridItem[] = [];
  for (const provider of providers.data ?? []) {
    const providerKey = `${provider.name}-account`;
    const providerConnections = (connections.data ?? []).filter((item) => item.providerName === providerKey);
    const isConnecting = connectingProvider === provider.name;
    const providerLabel =
      provider.name === 'openai'
        ? uiText('oauth.provider.openai')
        : provider.name === 'github-copilot'
          ? uiText('oauth.provider.githubCopilot')
          : provider.displayName;
    const multiAccount = provider.supportsMultipleAccounts === true || provider.name === 'openai';

    if (providerConnections.length === 0) {
      gridItems.push({
        id: provider.name,
        name: providerLabel,
        description: uiText('console.no.connected.accounts.e2670a'),
        iconNode: <ProviderBrandIcon name={provider.name} size="sm" />,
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
          ) : (
            <Button
              variant="primary"
              size="sm"
              disabled={!!connectingProvider}
              onClick={() => void handleConnect(provider.name, multiAccount ? { mode: 'add' } : undefined)}
              leftIcon={<Icon name="LogIn" size="sm" />}
            >
              {isConnecting ? uiText('components.connecting.4c5412') : uiText('console.connect.account.613cce')}
            </Button>
          ),
      });
      continue;
    }

    for (const connection of providerConnections) {
      const connected = connection.status === 'connected';
      const requiresReauth = connection.status === 'requires_reauth';
      const unavailable = connection.status === 'subscription_unavailable';
      const runtimeError = connection.status === 'runtime_error';
      const accountIdentity = connection.userEmail ?? connection.userName ?? connection.accountId ?? connection.id.slice(0, 8);
      const displayTitle = connection.label?.trim() ? `${providerLabel} · ${connection.label.trim()}` : providerLabel;
      const isEditingLabel = editingLabelId === connection.id;

      gridItems.push({
        id: `${provider.name}:${connection.id}`,
        name: displayTitle,
        description: connected
          ? uiText('console.connected.as.ee32cf', { value0: accountIdentity })
          : requiresReauth
            ? uiText('console.authentication.required.4b3b93')
            : unavailable
              ? uiText('console.copilot.subscription.unavailable.89e07a')
              : runtimeError
                ? uiText('console.official.runtime.unavailable.01048e')
                : uiText('console.no.connected.accounts.e2670a'),
        iconNode: <ProviderBrandIcon name={provider.name} size="sm" />,
        badges: (
          <Inline gap={4} align="center" wrap>
            {connected ? (
              <Chip tone="ok">{uiText('components.connected.f66a28')}</Chip>
            ) : requiresReauth || unavailable || runtimeError ? (
              <Chip tone="default">{uiText('console.attention.df97e7')}</Chip>
            ) : null}
            {connection.isDefault && providerConnections.length > 1 ? <Chip tone="accent">{uiText('oauth.defaultBadge')}</Chip> : null}
          </Inline>
        ),
        footer: isEditingLabel ? (
          <Inline gap={6} align="center" wrap>
            <input
              type="text"
              className={INPUT_CLASS}
              value={labelDraft}
              maxLength={100}
              placeholder={uiText('oauth.labelPlaceholder')}
              onChange={(event) => setLabelDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void handleSaveLabel(connection.id);
                if (event.key === 'Escape') {
                  setEditingLabelId(null);
                  setLabelDraft('');
                }
              }}
              style={{ minWidth: 140, height: 28, fontSize: 12 }}
            />
            <Button variant="primary" size="sm" disabled={updateLabel.isPending} onClick={() => void handleSaveLabel(connection.id)}>
              {uiText('oauth.saveLabel')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setEditingLabelId(null);
                setLabelDraft('');
              }}
            >
              {uiText('common.cancel')}
            </Button>
          </Inline>
        ) : isConnecting && provider.name === 'openai' ? (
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
        ) : (
          <Inline gap={4} align="center" wrap>
            {multiAccount ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingLabelId(connection.id);
                  setLabelDraft(connection.label ?? '');
                }}
              >
                {uiText('oauth.editLabel')}
              </Button>
            ) : null}
            {multiAccount && !connection.isDefault ? (
              <Button variant="ghost" size="sm" disabled={setDefault.isPending} onClick={() => setDefault.mutate({ connectionId: connection.id })}>
                {uiText('oauth.setDefault')}
              </Button>
            ) : null}
            {provider.name === 'openai' ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={!!connectingProvider}
                onClick={() => void handleConnect(provider.name, { mode: 'replace', replaceConnectionId: connection.id })}
              >
                {requiresReauth ? uiText('components.reconnect.64d04a') : uiText('oauth.replaceAccount')}
              </Button>
            ) : !connected ? (
              <Button
                variant="primary"
                size="sm"
                disabled={!!connectingProvider}
                onClick={() => void handleConnect(provider.name)}
                leftIcon={<Icon name="LogIn" size="sm" />}
              >
                {requiresReauth ? uiText('components.reconnect.64d04a') : uiText('console.connect.account.613cce')}
              </Button>
            ) : null}
            <Button variant="ghost" size="sm" disabled={disconnectOAuth.isPending} onClick={() => disconnectOAuth.mutate(connection.id)}>
              {uiText('console.disconnect.f2bfd8')}
            </Button>
          </Inline>
        ),
      });
    }

    if (multiAccount) {
      gridItems.push({
        id: `${provider.name}:add`,
        name: `${providerLabel} · ${uiText('oauth.addAccount')}`,
        description: uiText('console.use.the.models.included.in.your.subscription.connections.and.7d02c9'),
        icon: 'Plus',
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
          ) : (
            <Button
              variant="primary"
              size="sm"
              disabled={!!connectingProvider}
              onClick={() => void handleConnect(provider.name, { mode: 'add' })}
              leftIcon={<Icon name="LogIn" size="sm" />}
            >
              {isConnecting ? uiText('components.connecting.4c5412') : uiText('oauth.addAccount')}
            </Button>
          ),
      });
    }
  }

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

  const allConnections = connections.data ?? [];
  const connectedCount = allConnections.filter((item) => item.status === 'connected').length;
  const attentionCount = allConnections.filter(
    (item) => item.status === 'requires_reauth' || item.status === 'subscription_unavailable' || item.status === 'runtime_error',
  ).length;
  const supportedCount = providers.data?.length ?? 0;

  return (
    <div className={frame.page}>
      <section className={frame.kpiGrid3} aria-label={uiText('components.oauth.providers.e38ffb')}>
        <div className={frame.kpiCard}>
          <div className={frame.kpiLabelRow}>
            <span className={frame.kpiDotOk} aria-hidden="true" />
            <span className={frame.kpiLabel}>{uiText('console.oauth.kpi.connected')}</span>
          </div>
          <span className={frame.kpiValue}>{connectedCount}</span>
        </div>
        <div className={frame.kpiCard}>
          <div className={frame.kpiLabelRow}>
            <span className={frame.kpiLabel}>{uiText('console.oauth.kpi.providers')}</span>
          </div>
          <span className={frame.kpiValue}>{supportedCount}</span>
        </div>
        <div className={frame.kpiCard}>
          <div className={frame.kpiLabelRow}>
            {attentionCount > 0 ? <span className={frame.kpiDotWarn} aria-hidden="true" /> : null}
            <span className={frame.kpiLabel}>{uiText('console.oauth.kpi.attention')}</span>
          </div>
          <span className={frame.kpiValue}>{attentionCount}</span>
        </div>
      </section>

      <div className={frame.contextBanner}>
        <div className={frame.contextBannerText}>
          <span className={frame.contextBannerTitle}>{uiText('console.connect.with.subscription.858670')}</span>
          <span className={frame.contextBannerDesc}>{uiText('console.use.the.models.included.in.your.subscription.connections.and.7d02c9')}</span>
        </div>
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
    </div>
  );
}
