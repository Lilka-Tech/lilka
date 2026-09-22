import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { openExternalUrl } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';

/**
 * "Configurar Lilka Free" — maximum-automation onboarding for the umbrella free
 * provider. A single button opens a dialog that lets the user, from one place:
 *  - open each free-tier provider's key page and paste the key,
 *  - connect a free subscription account (Copilot / ChatGPT) via OAuth,
 *  - install and (where supported) log in to free ACP agents.
 * Every external or state-changing action is behind an explicit consent step.
 */

const overlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1200,
  display: 'grid',
  placeItems: 'center',
  overflow: 'auto',
  padding: 16,
  background: 'oklch(0.12 0.01 300 / 0.62)',
};

const dialogStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  flexDirection: 'column',
  width: 'min(680px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  overflow: 'hidden',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  boxShadow: 'var(--lk-sh-pop)',
  outline: 'none',
};

const sectionStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  padding: 12,
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-sm)',
};

type ConsentRequest = { title: string; message: string; onConfirm: () => void };

function wizardPendingState(input: {
  setupError: boolean;
  setupErrorMessage?: string;
  initOAuthPending: boolean;
  completeOAuthPending: boolean;
  installPending: boolean;
  installRegistryId?: string;
}) {
  return {
    loadError: input.setupError ? (input.setupErrorMessage ?? uiText('lilkaFree.loadFailed')) : null,
    oauthPending: input.initOAuthPending || input.completeOAuthPending,
    installingRegistryId: input.installPending ? (input.installRegistryId ?? null) : null,
  };
}

async function connectFreeOAuth(
  provider: string,
  init: (input: { provider: string }) => Promise<{ authUrl?: string | null }>,
  complete: (input: { provider: string }) => Promise<unknown>,
  setError: (message: string | null) => void,
) {
  setError(null);
  try {
    const { authUrl } = await init({ provider });
    if (authUrl) openExternalUrl(authUrl);
    await complete({ provider });
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

type LoginAllReport = {
  apiKeySites: Array<{ keyCreationUrl: string }>;
  oauth: { connected: boolean; provider: string };
  acps: Array<{ installed: boolean; loginStarted: boolean }>;
};

async function loginAllFree(
  load: () => Promise<LoginAllReport>,
  connectOAuth: (provider: string) => Promise<void>,
  setNotice: (message: string) => void,
  setError: (message: string | null) => void,
  invalidate: () => void,
) {
  setError(null);
  setNotice(uiText('lilkaFree.loginStarting'));
  try {
    const report = await load();
    for (const site of report.apiKeySites) openExternalUrl(site.keyCreationUrl);
    if (!report.oauth.connected) await connectOAuth(report.oauth.provider);
    const installed = report.acps.filter((agent) => agent.installed).length;
    const loggedIn = report.acps.filter((agent) => agent.loginStarted).length;
    setNotice(
      uiText('lilkaFree.loginReport', {
        installed,
        total: report.acps.length,
        logins: loggedIn,
        sites: report.apiKeySites.length,
      }),
    );
    invalidate();
  } catch (error) {
    setError(error instanceof Error ? error.message : String(error));
  }
}

function useApplyApiKeyMutation(setNotice: (message: string) => void, setError: (message: string | null) => void) {
  const utils = trpc.useUtils();
  return trpc.freeSetupRouter.applyFreeApiKey.useMutation({
    onSuccess: () => {
      setNotice(uiText('lilkaFree.keySaved'));
      setError(null);
      void utils.freeSetupRouter.describeFreeSetup.invalidate();
      void utils.modelRouter.queryModels.invalidate();
    },
    onError: (error) => setError(error.message),
  });
}

function useCompleteOAuthMutation(setNotice: (message: string) => void, setError: (message: string | null) => void) {
  const utils = trpc.useUtils();
  return trpc.freeSetupRouter.completeFreeOAuth.useMutation({
    onSuccess: () => {
      setNotice(uiText('lilkaFree.accountConnected'));
      setError(null);
      void utils.freeSetupRouter.describeFreeSetup.invalidate();
      void utils.modelRouter.queryModels.invalidate();
    },
    onError: (error) => setError(error.message),
  });
}

function useInstallAcpMutation(setNotice: (message: string) => void, setError: (message: string | null) => void) {
  const utils = trpc.useUtils();
  return trpc.freeSetupRouter.installFreeAcp.useMutation({
    onSuccess: (result) => {
      setNotice(
        result.healthy
          ? uiText('lilkaFree.agentConnected')
          : uiText('lilkaFree.agentFailed', {
              error: result.error ?? uiText('lilkaFree.unknownError'),
            }),
      );
      setError(null);
      void utils.freeSetupRouter.describeFreeSetup.invalidate();
      void utils.modelRouter.queryModels.invalidate();
    },
    onError: (error) => setError(error.message),
  });
}

export function LilkaFreeWizard() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: 12,
          border: '1px solid var(--lk-border)',
          borderRadius: 'var(--lk-r-sm)',
          background: 'var(--lk-accent-soft)',
        }}
      >
        <Icon name="Model" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} aria-hidden />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 650 }}>{uiText('lilkaFree.name')}</div>
          <div
            style={{
              fontSize: 11.5,
              lineHeight: 1.45,
              color: 'var(--lk-fg-3)',
            }}
          >
            {uiText('lilkaFree.intro')}
          </div>
        </div>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Settings" size="sm" />} onClick={() => setOpen(true)}>
          {uiText('lilkaFree.setup')}
        </Button>
      </div>
      {open ? <LilkaFreeWizardDialog onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** Controlled entry point so other views (e.g. the Providers tab) can open the same wizard. */
export function LilkaFreeSetupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <LilkaFreeWizardDialog onClose={onClose} />;
}

function LilkaFreeWizardDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const utils = trpc.useUtils();
  const setup = trpc.freeSetupRouter.describeFreeSetup.useQuery();

  const [consent, setConsent] = useState<ConsentRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const invalidateAll = () => {
    void utils.freeSetupRouter.describeFreeSetup.invalidate();
    void utils.modelRouter.queryModels.invalidate();
  };

  const applyApiKey = useApplyApiKeyMutation(setNotice, setError);
  const initOAuth = trpc.freeSetupRouter.initFreeOAuth.useMutation();
  const completeOAuth = useCompleteOAuthMutation(setNotice, setError);
  const installAcp = useInstallAcpMutation(setNotice, setError);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => dialogRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  const handleConnectOAuth = async (provider: string) => {
    await connectFreeOAuth(provider, initOAuth.mutateAsync, completeOAuth.mutateAsync, setError);
  };

  const loginAll = trpc.freeSetupRouter.loginAllFree.useMutation();

  // One click: install every ACP + start their logins (server-side), open each
  // pending API-key site, and connect GitHub Copilot OAuth. Runs behind consent.
  const handleLoginAll = async () => {
    await loginAllFree(loginAll.mutateAsync, handleConnectOAuth, setNotice, setError, invalidateAll);
  };

  if (typeof document === 'undefined') return null;

  const data = setup.data;
  const pendingState = wizardPendingState({
    setupError: setup.isError,
    setupErrorMessage: setup.error?.message,
    initOAuthPending: initOAuth.isPending,
    completeOAuthPending: completeOAuth.isPending,
    installPending: installAcp.isPending,
    installRegistryId: installAcp.variables?.registryId,
  });

  const dialog = (
    <div style={overlayStyle}>
      <button
        type="button"
        aria-label={uiText('common.close')}
        tabIndex={-1}
        onClick={onClose}
        style={{
          position: 'absolute',
          inset: 0,
          cursor: 'default',
          border: 0,
          background: 'transparent',
        }}
      />
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={dialogStyle}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '14px 16px',
            borderBottom: '1px solid var(--lk-divider)',
            flexShrink: 0,
          }}
        >
          <Icon name="Model" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} aria-hidden />
          <h2
            id={titleId}
            style={{
              margin: 0,
              flex: 1,
              minWidth: 0,
              fontSize: 15,
              fontWeight: 650,
            }}
          >
            {uiText('lilkaFree.setup')}
          </h2>
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('common.close')} onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <WizardBody
          data={data}
          notice={notice}
          error={error}
          loading={setup.isLoading}
          loadError={pendingState.loadError}
          loginPending={loginAll.isPending}
          apiKeyPending={applyApiKey.isPending}
          oauthPending={pendingState.oauthPending}
          installingRegistryId={pendingState.installingRegistryId}
          onConsent={setConsent}
          onLoginAll={handleLoginAll}
          onConnectOAuth={handleConnectOAuth}
          onSaveApiKey={(provider, apiKey) => applyApiKey.mutate({ provider, apiKey })}
          onInstallAcp={(registryId) => installAcp.mutate({ registryId })}
        />

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            padding: '12px 16px',
            borderTop: '1px solid var(--lk-divider)',
            flexShrink: 0,
          }}
        >
          <Button variant="ghost" size="sm" onClick={onClose}>
            {uiText('components.done.431092')}
          </Button>
        </div>
      </section>

      <WizardConsentDialog consent={consent} onCancel={() => setConsent(null)} />
    </div>
  );

  return createPortal(dialog, document.body);
}

function WizardConsentDialog({ consent, onCancel }: { consent: ConsentRequest | null; onCancel: () => void }) {
  return (
    <ConfirmDialog
      isOpen={Boolean(consent)}
      title={consent?.title ?? ''}
      message={consent?.message ?? ''}
      confirmLabel={uiText('lilkaFree.continue')}
      cancelLabel={uiText('common.cancel')}
      variant="primary"
      onConfirm={() => consent?.onConfirm()}
      onCancel={onCancel}
    />
  );
}

function WizardBody({
  data,
  notice,
  error,
  loading,
  loadError,
  loginPending,
  apiKeyPending,
  oauthPending,
  installingRegistryId,
  onConsent,
  onLoginAll,
  onConnectOAuth,
  onSaveApiKey,
  onInstallAcp,
}: {
  data?: { apiKeys: ApiKeyStep[]; oauth: OAuthStep[]; acps: AcpStep[] };
  notice: string | null;
  error: string | null;
  loading: boolean;
  loadError: string | null;
  loginPending: boolean;
  apiKeyPending: boolean;
  oauthPending: boolean;
  installingRegistryId: string | null;
  onConsent: (request: ConsentRequest | null) => void;
  onLoginAll: () => Promise<void>;
  onConnectOAuth: (provider: string) => Promise<void>;
  onSaveApiKey: (provider: string, apiKey: string) => void;
  onInstallAcp: (registryId: string) => void;
}) {
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
      }}
    >
      <LoginAllCard pending={loginPending} onConsent={onConsent} onLoginAll={onLoginAll} />
      {notice ? (
        <InlineStatus tone="success" compact>
          {notice}
        </InlineStatus>
      ) : null}
      {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
      {loading ? <InlineStatus compact>{uiText('lilkaFree.loading')}</InlineStatus> : null}
      {loadError ? <InlineStatus tone="error">{loadError}</InlineStatus> : null}
      {data ? (
        <>
          <ApiKeysSection
            steps={data.apiKeys}
            isSaving={apiKeyPending}
            onOpenSite={(url, name) =>
              onConsent({
                title: uiText('lilkaFree.externalSite'),
                message: uiText('lilkaFree.externalSiteConsent', { name }),
                onConfirm: () => {
                  openExternalUrl(url);
                  onConsent(null);
                },
              })
            }
            onSave={onSaveApiKey}
          />
          <OAuthSection
            steps={data.oauth}
            isConnecting={oauthPending}
            onConnect={(provider, name) =>
              onConsent({
                title: uiText('lilkaFree.connectAccount'),
                message: uiText('lilkaFree.connectConsent', { name }),
                onConfirm: () => {
                  onConsent(null);
                  void onConnectOAuth(provider);
                },
              })
            }
          />
          <AcpSection
            steps={data.acps}
            installingRegistryId={installingRegistryId}
            onInstall={(registryId, name) =>
              onConsent({
                title: uiText('lilkaFree.installAgent'),
                message: uiText('lilkaFree.installConsent', { name }),
                onConfirm: () => {
                  onConsent(null);
                  onInstallAcp(registryId);
                },
              })
            }
          />
        </>
      ) : null}
    </div>
  );
}

function LoginAllCard({
  pending,
  onConsent,
  onLoginAll,
}: {
  pending: boolean;
  onConsent: (request: ConsentRequest | null) => void;
  onLoginAll: () => Promise<void>;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        border: '1px solid var(--lk-border)',
        borderRadius: 'var(--lk-r-sm)',
        background: 'var(--lk-accent-soft)',
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 650 }}>{uiText('lilkaFree.loginAll')}</div>
        <div style={{ fontSize: 11, lineHeight: 1.4, color: 'var(--lk-fg-3)' }}>{uiText('lilkaFree.loginDescription')}</div>
      </div>
      <Button
        variant="primary"
        size="sm"
        disabled={pending}
        leftIcon={<Icon name="LogIn" size="sm" />}
        onClick={() =>
          onConsent({
            title: uiText('lilkaFree.loginAll'),
            message: uiText('lilkaFree.loginConsent'),
            onConfirm: () => {
              onConsent(null);
              void onLoginAll();
            },
          })
        }
      >
        {pending ? uiText('lilkaFree.settingUp') : uiText('lilkaFree.loginAll')}
      </Button>
    </div>
  );
}

type ApiKeyStep = {
  provider: string;
  displayName: string;
  keyCreationUrl: string;
  configured: boolean;
};

function ApiKeysSection({
  steps,
  isSaving,
  onOpenSite,
  onSave,
}: {
  steps: ApiKeyStep[];
  isSaving: boolean;
  onOpenSite: (url: string, displayName: string) => void;
  onSave: (provider: string, apiKey: string) => void;
}) {
  const [keys, setKeys] = useState<Record<string, string>>({});

  return (
    <div style={sectionStyle}>
      <SectionHeader title={uiText('lilkaFree.apiKeys')} subtitle={uiText('lilkaFree.apiKeysHelp')} />
      {steps.map((step) => (
        <div
          key={step.provider}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(120px, 160px) 1fr auto',
            gap: 8,
            alignItems: 'center',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minWidth: 0,
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {step.displayName}
            </span>
            {step.configured ? <Chip tone="ok">{uiText('lilkaFree.configured')}</Chip> : null}
          </div>
          <input
            className={INPUT_CLASS}
            type="password"
            aria-label={uiText('lilkaFree.apiKeyLabel', {
              name: step.displayName,
            })}
            placeholder={step.configured ? uiText('lilkaFree.replaceKey') : uiText('lilkaFree.pasteKey')}
            value={keys[step.provider] ?? ''}
            onChange={(e) =>
              setKeys((current) => ({
                ...current,
                [step.provider]: e.target.value,
              }))
            }
            style={{ width: '100%', minWidth: 0 }}
          />
          <div style={{ display: 'flex', gap: 6 }}>
            <Button variant="ghost" size="sm" leftIcon={<Icon name="Link" size="sm" />} onClick={() => onOpenSite(step.keyCreationUrl, step.displayName)}>
              {uiText('lilkaFree.openSite')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isSaving || !keys[step.provider]?.trim()}
              onClick={() => {
                onSave(step.provider, keys[step.provider]?.trim() ?? '');
                setKeys((current) => ({ ...current, [step.provider]: '' }));
              }}
            >
              {uiText('chat.save.93bf2d')}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

type OAuthStep = { provider: string; displayName: string; connected: boolean };

function OAuthSection({
  steps,
  isConnecting,
  onConnect,
}: {
  steps: OAuthStep[];
  isConnecting: boolean;
  onConnect: (provider: string, displayName: string) => void;
}) {
  return (
    <div style={sectionStyle}>
      <SectionHeader title={uiText('lilkaFree.subscriptions')} subtitle={uiText('lilkaFree.subscriptionsHelp')} />
      {steps.map((step) => (
        <div
          key={step.provider}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minWidth: 0,
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 600 }}>{step.displayName}</span>
            {step.connected ? <Chip tone="ok">{uiText('components.connected.ef40db')}</Chip> : null}
          </div>
          <Button
            variant={step.connected ? 'ghost' : 'primary'}
            size="sm"
            disabled={isConnecting || step.connected}
            leftIcon={<Icon name="LogIn" size="sm" />}
            onClick={() => onConnect(step.provider, step.displayName)}
          >
            {step.connected ? uiText('components.connected.ef40db') : uiText('connectors.connect.7765ef')}
          </Button>
        </div>
      ))}
    </div>
  );
}

type AcpStep = {
  registryId: string;
  name: string;
  distributionType: string;
  installed: boolean;
  healthy: boolean;
  supportsConsoleLogin: boolean;
};

function AcpSection({
  steps,
  installingRegistryId,
  onInstall,
}: {
  steps: AcpStep[];
  installingRegistryId: string | null;
  onInstall: (registryId: string, name: string) => void;
}) {
  return (
    <div style={sectionStyle}>
      <SectionHeader title={uiText('lilkaFree.acpAgents')} subtitle={uiText('lilkaFree.acpHelp')} />
      {steps.map((step) => (
        <div
          key={step.registryId}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minWidth: 0,
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 600 }}>{step.name}</span>
            {step.installed ? (
              <Chip tone={step.healthy ? 'ok' : 'default'}>{step.healthy ? uiText('components.connected.ef40db') : uiText('components.installed.256806')}</Chip>
            ) : null}
            {step.distributionType === 'unsupported' ? <Chip tone="default">{uiText('common.unavailable')}</Chip> : null}
          </div>
          <Button
            variant={step.installed ? 'ghost' : 'primary'}
            size="sm"
            disabled={installingRegistryId === step.registryId || step.distributionType === 'unsupported'}
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => onInstall(step.registryId, step.name)}
          >
            {installingRegistryId === step.registryId
              ? uiText('processing.installing')
              : step.installed
                ? uiText('lilkaFree.reinstall')
                : uiText('lilkaFree.installConnect')}
          </Button>
        </div>
      ))}
    </div>
  );
}

function SectionHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <div style={{ fontSize: 13, fontWeight: 650 }}>{title}</div>
      <div style={{ fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>{subtitle}</div>
    </div>
  );
}
