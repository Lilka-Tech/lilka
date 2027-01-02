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

function getSetupSteps(data: { apiKeys?: ApiKeyStep[] } | undefined): ApiKeyStep[] {
  return data?.apiKeys ?? [];
}

function openFirstStepUrl(steps: ApiKeyStep[]): void {
  if (steps[0]) openExternalUrl(steps[0].keyCreationUrl);
}

function buildApplyKeyPayload(provider: string, apiKey: string, accountId?: string) {
  return accountId ? { provider, apiKey, accountId } : { provider, apiKey };
}

function hasConfiguredResource(savedKeyCount: number, steps: ApiKeyStep[]): boolean {
  return savedKeyCount > 0 || steps.some((step) => step.configured);
}

function WizardStatusBanners({ isLoading, isError, loadError, error }: { isLoading: boolean; isError: boolean; loadError?: string; error: string | null }) {
  return (
    <>
      <InlineStatus compact>{uiText('lilkaFree.automaticDefaults')}</InlineStatus>
      {isLoading && <InlineStatus>{uiText('lilkaFree.loading')}</InlineStatus>}
      {isError && <InlineStatus tone="error">{loadError ?? uiText('lilkaFree.loadFailed')}</InlineStatus>}
      {error && <InlineStatus tone="error">{error}</InlineStatus>}
    </>
  );
}

function ProviderStepMeta({ step, chipTone, chipLabel }: { step: ApiKeyStep; chipTone: 'ok' | 'default'; chipLabel: string }) {
  const hint = providerSetupHint(step.provider);
  return (
    <div className={styles.providerMeta}>
      <Inline align="center" gap={8} wrap>
        <strong>{step.displayName}</strong>
        <Chip tone={chipTone}>{chipLabel}</Chip>
      </Inline>
      {hint && (
        <Text as="span" size={12} tone="muted">
          {hint}
        </Text>
      )}
    </div>
  );
}

function KeylessProviderSection({ steps, busy }: { steps: ApiKeyStep[]; busy: boolean }) {
  if (steps.length === 0) return null;
  return (
    <div className={styles.card}>
      <strong>{uiText('lilkaFree.keylessSection', { count: steps.length })}</strong>
      {steps.map((step) => (
        <div key={step.provider} className={styles.providerRow}>
          <ProviderStepMeta step={step} chipTone="ok" chipLabel={uiText('lilkaFree.keylessReady')} />
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => openExternalUrl(step.keyCreationUrl)}>
            {uiText('lilkaFree.openSite')}
          </Button>
        </div>
      ))}
    </div>
  );
}

function ApiKeyProviderSection({ steps, busy, onSelectStep }: { steps: ApiKeyStep[]; busy: boolean; onSelectStep: (step: ApiKeyStep) => void }) {
  return (
    <div className={styles.card}>
      <strong>{uiText('lilkaFree.apiKeysSection', { count: steps.length })}</strong>
      <div className={styles.providerList}>
        {steps.map((step) => (
          <div key={step.provider} className={styles.providerRow}>
            <ProviderStepMeta
              step={step}
              chipTone={step.configured ? 'ok' : 'default'}
              chipLabel={uiText(step.configured ? 'lilkaFree.configured' : 'lilkaFree.pending')}
            />
            <Inline align="center" gap={6} wrap>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => openExternalUrl(step.keyCreationUrl)}>
                {uiText('lilkaFree.openSite')}
              </Button>
              <Button size="sm" disabled={busy} onClick={() => onSelectStep(step)}>
                {uiText(step.configured ? 'lilkaFree.replaceKeyShort' : 'lilkaFree.enterKey')}
              </Button>
            </Inline>
          </div>
        ))}
      </div>
    </div>
  );
}

function IntroPhase({
  steps,
  busy,
  onStartGuided,
  onSelectStep,
}: {
  steps: ApiKeyStep[];
  busy: boolean;
  onStartGuided: (pendingSteps: ApiKeyStep[]) => void;
  onSelectStep: (step: ApiKeyStep) => void;
}) {
  const keylessSteps = steps.filter((step) => step.keyless);
  const apiKeySteps = steps.filter((step) => !step.keyless);
  const pendingApiKeySteps = apiKeySteps.filter((step) => !step.configured);
  const readyCount = steps.filter((step) => step.configured).length;

  return (
    <>
      <Inline align="center" justify="between" gap={8} wrap>
        <Text as="span" size={13} weight={600}>
          {uiText('lilkaFree.providersProgress', { ready: readyCount, total: steps.length })}
        </Text>
        {pendingApiKeySteps.length > 0 ? (
          <Button variant="primary" size="sm" disabled={busy} onClick={() => onStartGuided(pendingApiKeySteps)}>
            {uiText('lilkaFree.startGuidedKeys', { count: pendingApiKeySteps.length })}
          </Button>
        ) : (
          <Chip tone="ok">{uiText('lilkaFree.allKeysConfigured')}</Chip>
        )}
      </Inline>
      <p className={styles.paragraph}>{uiText('lilkaFree.guidedIntro')}</p>
      <KeylessProviderSection steps={keylessSteps} busy={busy} />
      <ApiKeyProviderSection steps={apiKeySteps} busy={busy} onSelectStep={onSelectStep} />
    </>
  );
}

function DonePhase({ hasResource, onBack, onClose }: { hasResource: boolean; onBack: () => void; onClose: () => void }) {
  return (
    <>
      <InlineStatus tone={hasResource ? 'success' : 'warning'}>{uiText(hasResource ? 'lilkaFree.setupFinished' : 'lilkaFree.noResources')}</InlineStatus>
      <p className={styles.paragraph}>{uiText('lilkaFree.completionHelp')}</p>
      <Inline justify="end" gap={8} align="stretch">
        <Button variant="ghost" onClick={onBack}>
          {uiText('lilkaFree.backToList')}
        </Button>
        <Button variant="primary" onClick={onClose}>
          {uiText('components.done.431092')}
        </Button>
      </Inline>
    </>
  );
}

function WizardPhaseContent({
  phase,
  hasData,
  steps,
  queue,
  keyIndex,
  busy,
  hasResource,
  onStartGuided,
  onSelectStep,
  onSaveKey,
  onSkipKey,
  onBackToIntro,
  onClose,
}: {
  phase: 'intro' | 'keys' | 'done';
  hasData: boolean;
  steps: ApiKeyStep[];
  queue: ApiKeyStep[];
  keyIndex: number;
  busy: boolean;
  hasResource: boolean;
  onStartGuided: (pendingSteps: ApiKeyStep[]) => void;
  onSelectStep: (step: ApiKeyStep) => void;
  onSaveKey: (key: string, accountId?: string) => Promise<void>;
  onSkipKey: () => void;
  onBackToIntro: () => void;
  onClose: () => void;
}) {
  if (phase === 'intro' && hasData) {
    return <IntroPhase steps={steps} busy={busy} onStartGuided={onStartGuided} onSelectStep={onSelectStep} />;
  }
  const activeStep = queue[keyIndex];
  if (phase === 'keys' && activeStep) {
    return (
      <ApiKeyInput
        key={activeStep.provider}
        step={activeStep}
        index={keyIndex}
        total={queue.length}
        saving={busy}
        onSave={onSaveKey}
        onSkip={onSkipKey}
        onBack={onBackToIntro}
      />
    );
  }
  if (phase === 'done') {
    return <DonePhase hasResource={hasResource} onBack={onBackToIntro} onClose={onClose} />;
  }
  return null;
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

  const allSteps = getSetupSteps(setup.data);

  const startKeys = (steps: ApiKeyStep[], isGuided = true) => {
    setError(null);
    setGuided(isGuided);
    setQueue(steps);
    setKeyIndex(0);
    setPhase(steps.length ? 'keys' : 'done');
    openFirstStepUrl(steps);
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
      await applyKey.mutateAsync(buildApplyKeyPayload(step.provider, key, accountId));
      setSavedKeyCount((count) => count + 1);
      invalidate();
      advanceKey();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const returnToIntro = () => {
    setError(null);
    setPhase('intro');
  };

  return (
    <Dialog open onClose={onClose} pending={busy} width={640} title={uiText('lilkaFree.setup')}>
      <div className={styles.dialogBody}>
        <WizardStatusBanners isLoading={setup.isLoading} isError={setup.isError} loadError={setup.error?.message} error={error} />
        <WizardPhaseContent
          phase={phase}
          hasData={Boolean(setup.data)}
          steps={allSteps}
          queue={queue}
          keyIndex={keyIndex}
          busy={busy}
          hasResource={hasConfiguredResource(savedKeyCount, allSteps)}
          onStartGuided={(steps) => startKeys(steps, true)}
          onSelectStep={(step) => startKeys([step], false)}
          onSaveKey={saveKey}
          onSkipKey={advanceKey}
          onBackToIntro={returnToIntro}
          onClose={onClose}
        />
      </div>
    </Dialog>
  );
}

function canSubmitApiKey(step: ApiKeyStep, apiKey: string, accountId: string): boolean {
  if (!apiKey.trim()) return false;
  return !step.requiresAccountId || Boolean(accountId.trim());
}

function AccountIdField({ id, value, disabled, onChange }: { id: string; value: string; disabled: boolean; onChange: (value: string) => void }) {
  return (
    <>
      <label htmlFor={id}>{uiText('lilkaFree.accountIdLabel')}</label>
      <input
        id={id}
        className={INPUT_CLASS}
        type="text"
        autoComplete="off"
        spellCheck={false}
        placeholder={uiText('lilkaFree.accountIdPlaceholder')}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </>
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

  const canSubmit = canSubmitApiKey(step, apiKey, accountId);
  const keyPlaceholder = uiText(step.configured ? 'lilkaFree.replaceKey' : 'lilkaFree.pasteKey');
  const submitLabel = uiText(saving ? 'lilkaFree.savingKey' : 'lilkaFree.saveContinue');

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || saving) return;
    const trimmedAccountId = step.requiresAccountId ? accountId.trim() : undefined;
    void onSave(apiKey.trim(), trimmedAccountId);
  };

  return (
    <form className={styles.card} onSubmit={handleSubmit}>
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
      {step.requiresAccountId && <AccountIdField id={accountInputId} value={accountId} disabled={saving} onChange={setAccountId} />}
      <label htmlFor={inputId}>{uiText('lilkaFree.apiKeyLabel', { name: step.displayName })}</label>
      <input
        ref={inputRef}
        id={inputId}
        className={INPUT_CLASS}
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={keyPlaceholder}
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
          {submitLabel}
        </Button>
      </Inline>
    </form>
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
