import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { openExternalUrl } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import { isLilkaFreeConfigured } from '@/client/lilka/utils/lilka-free-setup.client';
import styles from './LilkaFreeWizard.module.css';

type ApiKeyStep = {
  provider: string;
  displayName: string;
  keyCreationUrl: string;
  configured?: boolean;
  keyless?: boolean;
  requiresAccountId?: boolean;
};

const PROVIDER_HINT_KEYS: Readonly<Record<string, string>> = {
  'kilo-gateway': 'lilkaFree.hint.kilo-gateway',
  ovhcloud: 'lilkaFree.hint.ovhcloud',
  'opencode-zen': 'lilkaFree.hint.opencode-zen',
  openrouter: 'lilkaFree.hint.openrouter',
  freeai: 'lilkaFree.hint.freeai',
  groq: 'lilkaFree.hint.groq',
  'nvidia-nim': 'lilkaFree.hint.nvidia-nim',
  runcrate: 'lilkaFree.hint.runcrate',
  vaaya: 'lilkaFree.hint.vaaya',
  freeinference: 'lilkaFree.hint.freeinference',
  mistral: 'lilkaFree.hint.mistral',
  kimchi: 'lilkaFree.hint.kimchi',
  poolside: 'lilkaFree.hint.poolside',
  zai: 'lilkaFree.hint.zai',
  gonka: 'lilkaFree.hint.gonka',
  cloudflare: 'lilkaFree.hint.cloudflare',
  zenmux: 'lilkaFree.hint.zenmux',
  routeway: 'lilkaFree.hint.routeway',
  anyrouter: 'lilkaFree.hint.anyrouter',
  orcarouter: 'lilkaFree.hint.orcarouter',
  agnes: 'lilkaFree.hint.agnes',
  cohere: 'lilkaFree.hint.cohere',
};

function providerSetupHint(provider: string): string | null {
  const key = PROVIDER_HINT_KEYS[provider.toLowerCase()];
  return key ? uiText(key) : null;
}

export function LilkaFreeWizard() {
  const [open, setOpen] = useState(false);
  const setup = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const configured = isLilkaFreeConfigured(setup.data);
  if (setup.isLoading || configured) return null;
  return (
    <>
      <div className={styles.summaryCard}>
        <Icon name="Model" size="sm" aria-hidden />
        <div className={styles.flexOne}>
          <strong>{uiText('lilkaFree.name')}</strong>
          <Text as="div" size={12} tone="muted">
            {uiText('lilkaFree.automaticDefaults')}
          </Text>
        </div>
        <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
          {uiText('lilkaFree.setup')}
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
  const applyKey = trpc.freeSetupRouter.applyFreeApiKey.useMutation();
  const [phase, setPhase] = useState<'intro' | 'keys' | 'done'>('intro');
  const [queue, setQueue] = useState<ApiKeyStep[]>([]);
  const [keyIndex, setKeyIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [guided, setGuided] = useState(true);
  const [savedKeyCount, setSavedKeyCount] = useState(0);
  const busy = applyKey.isPending;

  const invalidate = () => {
    void utils.freeSetupRouter.describeFreeSetup.invalidate();
    void utils.modelRouter.queryModels.invalidate();
    void utils.providerRouter.queryProviders.invalidate();
  };

  const allSteps: ApiKeyStep[] = setup.data?.apiKeys ?? [];
  const keylessSteps = allSteps.filter((step) => step.keyless);
  const apiKeySteps = allSteps.filter((step) => !step.keyless);
  const pendingApiKeySteps = apiKeySteps.filter((step) => !step.configured);
  const readyCount = allSteps.filter((step) => step.configured).length;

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
    if (queue[next]) {
      openExternalUrl(queue[next].keyCreationUrl);
      return;
    }
    setPhase(guided ? 'done' : 'intro');
    invalidate();
  };

  const saveKey = async (key: string, accountId?: string) => {
    const step = queue[keyIndex];
    if (!step || applyKey.isPending) return;
    setError(null);
    try {
      await applyKey.mutateAsync({ provider: step.provider, apiKey: key, ...(accountId ? { accountId } : {}) });
      setSavedKeyCount((count) => count + 1);
      invalidate();
      advanceKey();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const hasResource = savedKeyCount > 0 || allSteps.some((step) => step.configured);

  return (
    <Dialog open onClose={onClose} pending={applyKey.isPending} width={640} title={uiText('lilkaFree.setup')}>
      <div className={styles.dialogBody}>
        <InlineStatus compact>{uiText('lilkaFree.automaticDefaults')}</InlineStatus>
        {setup.isLoading && <InlineStatus>{uiText('lilkaFree.loading')}</InlineStatus>}
        {setup.isError && <InlineStatus tone="error">{setup.error?.message ?? uiText('lilkaFree.loadFailed')}</InlineStatus>}
        {error && <InlineStatus tone="error">{error}</InlineStatus>}

        {phase === 'intro' && setup.data && (
          <>
            <Inline align="center" justify="between" gap={8} wrap>
              <Text as="span" size={13} weight={600}>
                {uiText('lilkaFree.providersProgress', { ready: readyCount, total: allSteps.length })}
              </Text>
              {pendingApiKeySteps.length > 0 ? (
                <Button variant="primary" size="sm" disabled={busy} onClick={() => startKeys(pendingApiKeySteps, true)}>
                  {uiText('lilkaFree.startGuidedKeys', { count: pendingApiKeySteps.length })}
                </Button>
              ) : (
                <Chip tone="ok">{uiText('lilkaFree.allKeysConfigured')}</Chip>
              )}
            </Inline>

            <p className={styles.paragraph}>{uiText('lilkaFree.guidedIntro')}</p>

            {keylessSteps.length > 0 && (
              <div className={styles.card}>
                <strong>{uiText('lilkaFree.keylessSection', { count: keylessSteps.length })}</strong>
                {keylessSteps.map((step) => {
                  const hint = providerSetupHint(step.provider);
                  return (
                    <div key={step.provider} className={styles.providerRow}>
                      <div className={styles.providerMeta}>
                        <Inline align="center" gap={8} wrap>
                          <strong>{step.displayName}</strong>
                          <Chip tone="ok">{uiText('lilkaFree.keylessReady')}</Chip>
                        </Inline>
                        {hint && (
                          <Text as="span" size={12} tone="muted">
                            {hint}
                          </Text>
                        )}
                      </div>
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => openExternalUrl(step.keyCreationUrl)}>
                        {uiText('lilkaFree.openSite')}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}

            <div className={styles.card}>
              <strong>{uiText('lilkaFree.apiKeysSection', { count: apiKeySteps.length })}</strong>
              <div className={styles.providerList}>
                {apiKeySteps.map((step) => {
                  const hint = providerSetupHint(step.provider);
                  return (
                    <div key={step.provider} className={styles.providerRow}>
                      <div className={styles.providerMeta}>
                        <Inline align="center" gap={8} wrap>
                          <strong>{step.displayName}</strong>
                          <Chip tone={step.configured ? 'ok' : 'default'}>{uiText(step.configured ? 'lilkaFree.configured' : 'lilkaFree.pending')}</Chip>
                        </Inline>
                        {hint && (
                          <Text as="span" size={12} tone="muted">
                            {hint}
                          </Text>
                        )}
                      </div>
                      <Inline align="center" gap={6} wrap>
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => openExternalUrl(step.keyCreationUrl)}>
                          {uiText('lilkaFree.openSite')}
                        </Button>
                        <Button size="sm" disabled={busy} onClick={() => startKeys([step], false)}>
                          {uiText(step.configured ? 'lilkaFree.replaceKeyShort' : 'lilkaFree.enterKey')}
                        </Button>
                      </Inline>
                    </div>
                  );
                })}
              </div>
            </div>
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
            onBack={() => {
              setError(null);
              setPhase('intro');
            }}
          />
        )}

        {phase === 'done' && (
          <>
            <InlineStatus tone={hasResource ? 'success' : 'warning'}>{uiText(hasResource ? 'lilkaFree.setupFinished' : 'lilkaFree.noResources')}</InlineStatus>
            <p className={styles.paragraph}>{uiText('lilkaFree.completionHelp')}</p>
            <Inline justify="end" gap={8} align="stretch">
              <Button variant="ghost" onClick={() => setPhase('intro')}>
                {uiText('lilkaFree.backToList')}
              </Button>
              <Button variant="primary" onClick={onClose}>
                {uiText('components.done.431092')}
              </Button>
            </Inline>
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
  onBack,
}: {
  step: ApiKeyStep;
  index: number;
  total: number;
  saving: boolean;
  onSave: (key: string, accountId?: string) => Promise<void>;
  onSkip: () => void;
  onBack: () => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const [accountId, setAccountId] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const accountInputId = useId();
  const hint = providerSetupHint(step.provider);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const canSubmit = Boolean(apiKey.trim()) && (!step.requiresAccountId || Boolean(accountId.trim()));
  return (
    <form
      className={styles.card}
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit && !saving) void onSave(apiKey.trim(), step.requiresAccountId ? accountId.trim() : undefined);
      }}
    >
      <Text as="span" size={12} tone="muted">
        {uiText('lilkaFree.keyProgress', { current: index + 1, total })}
      </Text>
      <strong>{step.displayName}</strong>
      {hint && (
        <Text as="p" size={13} className={styles.paragraph}>
          {hint}
        </Text>
      )}
      <Text as="p" size={12} tone="muted" className={styles.paragraph}>
        {uiText('lilkaFree.apiKeysHelp')}
      </Text>
      <Button variant="ghost" size="sm" disabled={saving} onClick={() => openExternalUrl(step.keyCreationUrl)}>
        {uiText('lilkaFree.openSite')}
      </Button>
      {step.requiresAccountId && (
        <>
          <label htmlFor={accountInputId}>{uiText('lilkaFree.accountIdLabel')}</label>
          <input
            id={accountInputId}
            className={INPUT_CLASS}
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder={uiText('lilkaFree.accountIdPlaceholder')}
            disabled={saving}
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
          />
        </>
      )}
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
      <Inline justify="end" gap={8} align="stretch">
        <Button variant="ghost" disabled={saving} onClick={onBack}>
          {uiText('lilkaFree.backToList')}
        </Button>
        <Button variant="ghost" disabled={saving} onClick={onSkip}>
          {uiText('lilkaFree.skip')}
        </Button>
        <Button type="submit" variant="primary" disabled={saving || !canSubmit}>
          {uiText(saving ? 'lilkaFree.savingKey' : 'lilkaFree.saveContinue')}
        </Button>
      </Inline>
    </form>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
