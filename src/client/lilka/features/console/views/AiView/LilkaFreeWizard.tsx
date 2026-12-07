import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { openExternalUrl } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';

const cardStyle: CSSProperties = {
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
  display: 'grid',
  gap: 10,
};

type ApiKeyStep = {
  provider: string;
  displayName: string;
  keyCreationUrl: string;
  configured?: boolean;
};
type LoginReport = {
  acps: Array<{
    registryId: string;
    installed: boolean;
    healthy?: boolean;
    loginStarted: boolean;
    installError?: string;
    loginError?: string;
  }>;
  apiKeySites: ApiKeyStep[];
  oauth: { provider: string; connected: boolean };
};

type FreeAcpSetupStep = {
  registryId: string;
  name: string;
  distributionType: string;
  installed: boolean;
  healthy: boolean;
};

export function LilkaFreeWizard() {
  const [open, setOpen] = useState(false);
  const setup = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const configured = Boolean(
    setup.data?.apiKeys.some((step) => step.configured) || setup.data?.oauth.some((step) => step.connected) || setup.data?.acps.some((step) => step.healthy),
  );
  if (setup.isLoading || configured) return null;
  return (
    <>
      <div
        style={{
          ...cardStyle,
          display: 'flex',
          alignItems: 'center',
          background: 'var(--lk-accent-soft)',
        }}
      >
        <Icon name="Model" size="sm" aria-hidden />
        <div style={{ flex: 1 }}>
          <strong>{uiText('lilkaFree.name')}</strong>
          <div style={{ fontSize: 12, color: 'var(--lk-fg-3)' }}>{uiText('lilkaFree.automaticDefaults')}</div>
        </div>
        <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
          {uiText(configured ? 'qa.free.manage' : 'lilkaFree.setup')}
        </Button>
      </div>
      <LilkaFreeSetupDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function LilkaFreeSetupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <LilkaFreeWizardDialog onClose={onClose} /> : null;
}

function LilkaFreeWizardDialog({ onClose }: { onClose: () => void }) {
  const utils = trpc.useUtils();
  const setup = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const loginAll = trpc.freeSetupRouter.loginAllFree.useMutation();
  const initOAuth = trpc.freeSetupRouter.initFreeOAuth.useMutation();
  const completeOAuth = trpc.freeSetupRouter.completeFreeOAuth.useMutation();
  const applyKey = trpc.freeSetupRouter.applyFreeApiKey.useMutation();
  const installAcp = trpc.freeSetupRouter.installFreeAcp.useMutation();
  const [phase, setPhase] = useState<'intro' | 'connections' | 'keys' | 'done'>('intro');
  const [report, setReport] = useState<LoginReport | null>(null);
  const [queue, setQueue] = useState<ApiKeyStep[]>([]);
  const [keyIndex, setKeyIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [guided, setGuided] = useState(true);
  const [savedKeyCount, setSavedKeyCount] = useState(0);
  const [installConfirm, setInstallConfirm] = useState<FreeAcpSetupStep | null>(null);
  const busy = connecting || applyKey.isPending || installAcp.isPending;

  const invalidate = () => {
    void utils.freeSetupRouter.describeFreeSetup.invalidate();
    void utils.modelRouter.queryModels.invalidate();
    void utils.acpRouter.queryAcpProviders.invalidate();
  };

  const connectOAuth = async (provider: string) => {
    setOauthError(null);
    try {
      const result = await initOAuth.mutateAsync({ provider });
      if (result.authUrl && !result.externalBrowserOpened) openExternalUrl(result.authUrl);
      await completeOAuth.mutateAsync({ provider });
      setReport((current) => (current ? { ...current, oauth: { ...current.oauth, connected: true } } : current));
      invalidate();
    } catch (cause) {
      setOauthError(errorMessage(cause));
    }
  };

  const startConnections = async () => {
    if (busy) return;
    setConnecting(true);
    setError(null);
    setPhase('connections');
    try {
      const result = await loginAll.mutateAsync();
      setReport(result);
      invalidate();
      // Subscription login is optional; the key flow follows the native ACP connections.
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setConnecting(false);
    }
  };

  const startKeys = (steps: ApiKeyStep[], isGuided = true) => {
    setError(null);
    setGuided(isGuided);
    setQueue(steps);
    setKeyIndex(0);
    setPhase(steps.length ? 'keys' : 'done');
    if (steps[0]) openExternalUrl(steps[0].keyCreationUrl);
  };
  const advanceKey = () => {
    setError(null);
    const next = keyIndex + 1;
    setKeyIndex(next);
    if (queue[next]) openExternalUrl(queue[next].keyCreationUrl);
    else {
      setPhase(guided ? 'done' : 'intro');
      invalidate();
    }
  };
  const saveKey = async (key: string) => {
    const step = queue[keyIndex];
    if (!step || applyKey.isPending) return;
    setError(null);
    try {
      await applyKey.mutateAsync({ provider: step.provider, apiKey: key });
      setSavedKeyCount((count) => count + 1);
      invalidate();
      advanceKey();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };
  const installAgent = async (registryId: string) => {
    setError(null);
    try {
      const result = await installAcp.mutateAsync({ registryId });
      setReport((current) =>
        current
          ? {
              ...current,
              acps: current.acps.map((agent) =>
                agent.registryId === registryId
                  ? {
                      registryId,
                      installed: true,
                      healthy: result.healthy,
                      loginStarted: false,
                      installError: undefined,
                      loginError: result.error ?? undefined,
                    }
                  : agent,
              ),
            }
          : current,
      );
      invalidate();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const confirmAndInstall = (agent: FreeAcpSetupStep) => {
    if (busy) return;
    if (agent.installed) {
      void installAgent(agent.registryId);
      return;
    }
    setInstallConfirm(agent);
  };

  const runConfirmedInstall = async () => {
    const agent = installConfirm;
    if (!agent) return;
    setInstallConfirm(null);
    await installAgent(agent.registryId);
  };

  const hasResource =
    savedKeyCount > 0 || setup.data?.apiKeys.some((step) => step.configured) || report?.acps.some((agent) => agent.healthy) || report?.oauth.connected;

  return (
    <Dialog open onClose={onClose} pending={applyKey.isPending} width={560} title={uiText('lilkaFree.setup')}>
      <div style={{ display: 'grid', gap: 14 }}>
        <InlineStatus compact>{uiText('lilkaFree.automaticDefaults')}</InlineStatus>
        {setup.isLoading && <InlineStatus>{uiText('lilkaFree.loading')}</InlineStatus>}
        {setup.isError && <InlineStatus tone="error">{setup.error?.message ?? uiText('lilkaFree.loadFailed')}</InlineStatus>}
        {error && <InlineStatus tone="error">{error}</InlineStatus>}
        {phase === 'intro' && setup.data && (
          <>
            <p style={{ margin: 0 }}>{uiText('lilkaFree.guidedIntro')}</p>
            <div style={cardStyle}>
              <strong>{uiText('lilkaFree.acpAgents')}</strong>
              <p style={{ margin: 0, fontSize: 13 }}>{uiText('lilkaFree.acpHelp')}</p>
              {setup.data.acps.map((agent) => (
                <div key={agent.registryId} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ flex: 1, minWidth: 120 }}>{agent.name}</span>
                  <Chip tone={agent.healthy ? 'ok' : 'default'}>
                    {uiText(agent.healthy ? 'components.connected.ef40db' : agent.installed ? 'lilkaFree.loginPending' : 'lilkaFree.notInstalled')}
                  </Chip>
                  {(!agent.installed || !agent.healthy) && (
                    <Button size="sm" disabled={busy || installConfirm !== null} onClick={() => confirmAndInstall(agent)}>
                      {uiText(installAcp.isPending ? 'lilkaFree.installing' : agent.installed ? 'lilkaFree.retry' : 'lilkaFree.installAgent')}
                    </Button>
                  )}
                </div>
              ))}
              {installConfirm && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <InlineStatus compact>{uiText('lilkaFree.installConsent', { name: installConfirm.name })}</InlineStatus>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <Button variant="ghost" size="sm" disabled={installAcp.isPending} onClick={() => setInstallConfirm(null)}>
                      {uiText('lilkaFree.skip')}
                    </Button>
                    <Button variant="primary" size="sm" disabled={installAcp.isPending} onClick={() => void runConfirmedInstall()}>
                      {uiText(installAcp.isPending ? 'lilkaFree.installing' : 'lilkaFree.continue')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
            <Button variant="primary" disabled={busy} onClick={() => void startConnections()}>
              {uiText('lilkaFree.startSetup')}
            </Button>
            <details>
              <summary>{uiText('lilkaFree.manageKeys')}</summary>
              <div style={{ ...cardStyle, marginTop: 8 }}>
                {setup.data.apiKeys.map((step) => (
                  <div key={step.provider} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ flex: 1 }}>{step.displayName}</span>
                    {step.configured && <Chip tone="ok">{uiText('lilkaFree.configured')}</Chip>}
                    <Button size="sm" disabled={busy} onClick={() => startKeys([step], false)}>
                      {uiText('lilkaFree.enterKey')}
                    </Button>
                  </div>
                ))}
              </div>
            </details>
          </>
        )}
        {phase === 'connections' && (
          <>
            <strong>{uiText('lilkaFree.connectionStep')}</strong>
            {connecting && <InlineStatus>{uiText('lilkaFree.loginStarting')}</InlineStatus>}
            {report && (
              <>
                <div style={cardStyle}>
                  {report.acps.map((agent) => (
                    <div key={agent.registryId} style={{ display: 'grid', gap: 4 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <span style={{ flex: 1 }}>{setup.data?.acps.find((step) => step.registryId === agent.registryId)?.name ?? agent.registryId}</span>
                        <Chip tone={agent.healthy ? 'ok' : 'default'}>
                          {uiText(agent.healthy ? 'components.connected.ef40db' : agent.installed ? 'lilkaFree.loginPending' : 'lilkaFree.notInstalled')}
                        </Chip>
                        {!agent.healthy && (
                          <Button
                            size="sm"
                            disabled={busy || installConfirm !== null}
                            onClick={() => {
                              const step = setup.data?.acps.find((entry) => entry.registryId === agent.registryId);
                              if (step) confirmAndInstall(step);
                              else void installAgent(agent.registryId);
                            }}
                          >
                            {uiText(agent.installed ? 'lilkaFree.retry' : 'lilkaFree.installAgent')}
                          </Button>
                        )}
                      </div>
                      {(agent.installError || agent.loginError) && (
                        <InlineStatus tone="error" compact>
                          {agent.installError ?? agent.loginError}
                        </InlineStatus>
                      )}
                    </div>
                  ))}
                </div>
                {installConfirm && (
                  <div style={{ ...cardStyle, marginTop: 0 }}>
                    <InlineStatus compact>{uiText('lilkaFree.installConsent', { name: installConfirm.name })}</InlineStatus>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                      <Button variant="ghost" size="sm" disabled={installAcp.isPending} onClick={() => setInstallConfirm(null)}>
                        {uiText('lilkaFree.skip')}
                      </Button>
                      <Button variant="primary" size="sm" disabled={installAcp.isPending} onClick={() => void runConfirmedInstall()}>
                        {uiText(installAcp.isPending ? 'lilkaFree.installing' : 'lilkaFree.continue')}
                      </Button>
                    </div>
                  </div>
                )}
                <div style={cardStyle}>
                  <span>{setup.data?.oauth.find((step) => step.provider === report.oauth.provider)?.displayName ?? report.oauth.provider}</span>
                  {report.oauth.connected ? (
                    <Chip tone="ok">{uiText('components.connected.ef40db')}</Chip>
                  ) : (
                    <>
                      {oauthError && <InlineStatus tone="error">{oauthError}</InlineStatus>}
                      <Button
                        size="sm"
                        disabled={busy || initOAuth.isPending || completeOAuth.isPending}
                        onClick={() => void connectOAuth(report.oauth.provider)}
                      >
                        {uiText('lilkaFree.connectAccount')}
                      </Button>
                    </>
                  )}
                </div>
                <Button variant="primary" disabled={busy || initOAuth.isPending || completeOAuth.isPending} onClick={() => startKeys(report.apiKeySites)}>
                  {uiText('lilkaFree.startKeys')}
                </Button>
              </>
            )}
            {!connecting && !report && (
              <Button variant="primary" onClick={() => void startConnections()}>
                {uiText('lilkaFree.retry')}
              </Button>
            )}
          </>
        )}
        {phase === 'keys' && queue[keyIndex] && (
          <ApiKeyInput
            key={queue[keyIndex].provider}
            step={queue[keyIndex]}
            index={keyIndex}
            total={queue.length}
            saving={applyKey.isPending}
            onSave={saveKey}
            onSkip={advanceKey}
          />
        )}
        {phase === 'done' && (
          <>
            <InlineStatus tone={hasResource ? 'success' : 'warning'}>{uiText(hasResource ? 'lilkaFree.setupFinished' : 'lilkaFree.noResources')}</InlineStatus>
            <p style={{ margin: 0 }}>{uiText('lilkaFree.completionHelp')}</p>
            <Button variant="primary" onClick={onClose}>
              {uiText('components.done.431092')}
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}

function ApiKeyInput({
  step,
  index,
  total,
  saving,
  onSave,
  onSkip,
}: {
  step: ApiKeyStep;
  index: number;
  total: number;
  saving: boolean;
  onSave: (key: string) => Promise<void>;
  onSkip: () => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  return (
    <form
      style={cardStyle}
      onSubmit={(event) => {
        event.preventDefault();
        if (apiKey.trim() && !saving) void onSave(apiKey.trim());
      }}
    >
      <span style={{ color: 'var(--lk-fg-3)', fontSize: 12 }}>{uiText('lilkaFree.keyProgress', { current: index + 1, total })}</span>
      <strong>{step.displayName}</strong>
      <p style={{ margin: 0, fontSize: 13 }}>{uiText('lilkaFree.apiKeysHelp')}</p>
      <Button variant="ghost" size="sm" disabled={saving} onClick={() => openExternalUrl(step.keyCreationUrl)}>
        {uiText('lilkaFree.openSite')}
      </Button>
      <label htmlFor={inputId}>{uiText('lilkaFree.apiKeyLabel', { name: step.displayName })}</label>
      <input
        ref={inputRef}
        id={inputId}
        className={INPUT_CLASS}
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={step.configured ? uiText('lilkaFree.replaceKey') : uiText('lilkaFree.pasteKey')}
        disabled={saving}
        value={apiKey}
        onChange={(event) => setApiKey(event.target.value)}
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <Button variant="ghost" disabled={saving} onClick={onSkip}>
          {uiText('lilkaFree.skip')}
        </Button>
        <Button type="submit" variant="primary" disabled={saving || !apiKey.trim()}>
          {uiText(saving ? 'lilkaFree.savingKey' : 'lilkaFree.saveContinue')}
        </Button>
      </div>
    </form>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
