import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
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
          <div style={{ fontSize: 13, fontWeight: 650 }}>Lilka Free</div>
          <div style={{ fontSize: 11.5, lineHeight: 1.45, color: 'var(--lk-fg-3)' }}>
            Configure uma vez e use modelos gratuitos automaticamente — chaves de tiers grátis, contas de assinatura e agentes ACP, com roteamento automático.
          </div>
        </div>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Settings" size="sm" />} onClick={() => setOpen(true)}>
          Configurar Lilka Free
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

  const applyApiKey = trpc.freeSetupRouter.applyFreeApiKey.useMutation({
    onSuccess: () => {
      setNotice('Chave salva e modelos atualizados.');
      setError(null);
      invalidateAll();
    },
    onError: (err) => setError(err.message),
  });
  const initOAuth = trpc.freeSetupRouter.initFreeOAuth.useMutation();
  const completeOAuth = trpc.freeSetupRouter.completeFreeOAuth.useMutation({
    onSuccess: () => {
      setNotice('Conta conectada.');
      setError(null);
      invalidateAll();
    },
    onError: (err) => setError(err.message),
  });
  const installAcp = trpc.freeSetupRouter.installFreeAcp.useMutation({
    onSuccess: (result) => {
      setNotice(result.healthy ? 'Agente ACP instalado e conectado.' : `Agente instalado, mas o teste falhou: ${result.error ?? 'erro desconhecido'}.`);
      setError(null);
      invalidateAll();
    },
    onError: (err) => setError(err.message),
  });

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
    setError(null);
    try {
      const { authUrl } = await initOAuth.mutateAsync({ provider });
      // PKCE providers return an authUrl to open in the user's default browser;
      // CLI-driven providers (GitHub Copilot) open the browser themselves and
      // return no authUrl. Either way the auth happens outside the Electron app.
      if (authUrl) openExternalUrl(authUrl);
      await completeOAuth.mutateAsync({ provider });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const loginAll = trpc.freeSetupRouter.loginAllFree.useMutation();

  // One click: install every ACP + start their logins (server-side), open each
  // pending API-key site, and connect GitHub Copilot OAuth. Runs behind consent.
  const handleLoginAll = async () => {
    setError(null);
    setNotice('Instalando agentes e abrindo logins…');
    try {
      const report = await loginAll.mutateAsync();
      // Open each pending API-key site so the user can grab the tokens.
      for (const site of report.apiKeySites) {
        openExternalUrl(site.keyCreationUrl);
      }
      // Connect GitHub Copilot (opens its own browser login) unless already done.
      if (!report.oauth.connected) {
        await handleConnectOAuth(report.oauth.provider);
      }
      const installed = report.acps.filter((a) => a.installed).length;
      const loggedIn = report.acps.filter((a) => a.loginStarted).length;
      setNotice(
        `Pronto: ${installed}/${report.acps.length} agentes instalados, ${loggedIn} logins iniciados, ${report.apiKeySites.length} site(s) de chave aberto(s).`,
      );
      invalidateAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (typeof document === 'undefined') return null;

  const data = setup.data;

  const dialog = (
    <div style={overlayStyle}>
      <button
        type="button"
        aria-label="Fechar"
        tabIndex={-1}
        onClick={onClose}
        style={{ position: 'absolute', inset: 0, cursor: 'default', border: 0, background: 'transparent' }}
      />
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={dialogStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--lk-divider)', flexShrink: 0 }}>
          <Icon name="Model" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} aria-hidden />
          <h2 id={titleId} style={{ margin: 0, flex: 1, minWidth: 0, fontSize: 15, fontWeight: 650 }}>
            Configurar Lilka Free
          </h2>
          <Button variant="ghost" size="sm" iconOnly aria-label="Fechar" onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        </div>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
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
              <div style={{ fontSize: 12.5, fontWeight: 650 }}>Fazer login em todos</div>
              <div style={{ fontSize: 11, lineHeight: 1.4, color: 'var(--lk-fg-3)' }}>
                Instala todos os agentes ACP e abre seus logins, conecta o GitHub Copilot e abre os sites das chaves de API gratuitas.
              </div>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={loginAll.isPending}
              leftIcon={<Icon name="LogIn" size="sm" />}
              onClick={() =>
                setConsent({
                  title: 'Fazer login em todos',
                  message:
                    'Isso vai instalar todos os agentes ACP gratuitos e iniciar o login de cada um no navegador, conectar o GitHub Copilot e abrir os sites das chaves de API gratuitas. Continuar?',
                  onConfirm: () => {
                    setConsent(null);
                    void handleLoginAll();
                  },
                })
              }
            >
              {loginAll.isPending ? 'Configurando…' : 'Fazer login em todos'}
            </Button>
          </div>
          {notice ? (
            <InlineStatus tone="success" compact>
              {notice}
            </InlineStatus>
          ) : null}
          {error ? <InlineStatus tone="error">{error}</InlineStatus> : null}
          {setup.isLoading ? <InlineStatus compact>Carregando recursos gratuitos…</InlineStatus> : null}
          {setup.isError ? <InlineStatus tone="error">{setup.error?.message ?? 'Não foi possível carregar a configuração.'}</InlineStatus> : null}

          {data ? (
            <>
              <ApiKeysSection
                steps={data.apiKeys}
                isSaving={applyApiKey.isPending}
                onOpenSite={(url, name) =>
                  setConsent({
                    title: 'Abrir site externo',
                    message: `Abrir a página de criação de chave de ${name} no navegador?`,
                    onConfirm: () => {
                      openExternalUrl(url);
                      setConsent(null);
                    },
                  })
                }
                onSave={(provider, apiKey) => applyApiKey.mutate({ provider, apiKey })}
              />

              <OAuthSection
                steps={data.oauth}
                isConnecting={initOAuth.isPending || completeOAuth.isPending}
                onConnect={(provider, displayName) =>
                  setConsent({
                    title: 'Conectar conta',
                    message: `Iniciar o login de ${displayName}? Uma janela do navegador será aberta para autenticação.`,
                    onConfirm: () => {
                      setConsent(null);
                      void handleConnectOAuth(provider);
                    },
                  })
                }
              />

              <AcpSection
                steps={data.acps}
                installingRegistryId={installAcp.isPending ? (installAcp.variables?.registryId ?? null) : null}
                onInstall={(registryId, name) =>
                  setConsent({
                    title: 'Instalar agente ACP',
                    message: `Instalar e conectar o agente "${name}"? Isso baixa e executa o agente localmente.`,
                    onConfirm: () => {
                      setConsent(null);
                      installAcp.mutate({ registryId });
                    },
                  })
                }
              />
            </>
          ) : null}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 16px', borderTop: '1px solid var(--lk-divider)', flexShrink: 0 }}>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Concluir
          </Button>
        </div>
      </section>

      <ConfirmDialog
        isOpen={Boolean(consent)}
        title={consent?.title ?? ''}
        message={consent?.message ?? ''}
        confirmLabel="Continuar"
        cancelLabel="Cancelar"
        variant="primary"
        onConfirm={() => consent?.onConfirm()}
        onCancel={() => setConsent(null)}
      />
    </div>
  );

  return createPortal(dialog, document.body);
}

type ApiKeyStep = { provider: string; displayName: string; keyCreationUrl: string; configured: boolean };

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
      <SectionHeader
        title="Chaves de API (tiers gratuitos)"
        subtitle="Abra o site, crie a chave e cole aqui. Salvar atualiza os modelos gratuitos disponíveis."
      />
      {steps.map((step) => (
        <div key={step.provider} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 160px) 1fr auto', gap: 8, alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis' }}>{step.displayName}</span>
            {step.configured ? <Chip tone="ok">ok</Chip> : null}
          </div>
          <input
            className={INPUT_CLASS}
            type="password"
            aria-label={`Chave de API de ${step.displayName}`}
            placeholder={step.configured ? 'Chave configurada — cole para substituir' : 'Cole a chave aqui'}
            value={keys[step.provider] ?? ''}
            onChange={(e) => setKeys((current) => ({ ...current, [step.provider]: e.target.value }))}
            style={{ width: '100%', minWidth: 0 }}
          />
          <div style={{ display: 'flex', gap: 6 }}>
            <Button variant="ghost" size="sm" leftIcon={<Icon name="Link" size="sm" />} onClick={() => onOpenSite(step.keyCreationUrl, step.displayName)}>
              Abrir site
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
              Salvar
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
      <SectionHeader title="Contas de assinatura" subtitle="Conecte contas que incluem uso de modelos no plano (GitHub Copilot, ChatGPT)." />
      {steps.map((step) => (
        <div key={step.provider} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>{step.displayName}</span>
            {step.connected ? <Chip tone="ok">conectado</Chip> : null}
          </div>
          <Button
            variant={step.connected ? 'ghost' : 'primary'}
            size="sm"
            disabled={isConnecting || step.connected}
            leftIcon={<Icon name="LogIn" size="sm" />}
            onClick={() => onConnect(step.provider, step.displayName)}
          >
            {step.connected ? 'Conectado' : 'Conectar'}
          </Button>
        </div>
      ))}
    </div>
  );
}

type AcpStep = { registryId: string; name: string; distributionType: string; installed: boolean; healthy: boolean; supportsConsoleLogin: boolean };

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
      <SectionHeader title="Agentes ACP" subtitle="Instale agentes gratuitos (Kilo Code, Grok, Gemini CLI, Qwen, etc.). Alguns pedem login pelo próprio CLI." />
      {steps.map((step) => (
        <div key={step.registryId} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>{step.name}</span>
            {step.installed ? <Chip tone={step.healthy ? 'ok' : 'default'}>{step.healthy ? 'conectado' : 'instalado'}</Chip> : null}
            {step.distributionType === 'unsupported' ? <Chip tone="default">indisponível</Chip> : null}
          </div>
          <Button
            variant={step.installed ? 'ghost' : 'primary'}
            size="sm"
            disabled={installingRegistryId === step.registryId || step.distributionType === 'unsupported'}
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => onInstall(step.registryId, step.name)}
          >
            {installingRegistryId === step.registryId ? 'Instalando…' : step.installed ? 'Reinstalar' : 'Instalar e conectar'}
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
