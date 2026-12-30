import { type RefObject, useId, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { openExternalUrl } from '@/client/lilka/lib/electron';
import { trpc } from '@/client/lilka/service';
import styles from './LilkaFreeProvidersPanel.module.css';

export type FreeProviderStep = {
  provider: string;
  displayName: string;
  keyCreationUrl: string;
  configured: boolean;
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

function providerHint(provider: string): string | null {
  const key = PROVIDER_HINT_KEYS[provider.toLowerCase()];
  return key ? uiText(key) : null;
}

function ProviderInlineKeyForm({
  step,
  saving,
  error,
  onSubmit,
  onCancel,
}: {
  step: FreeProviderStep;
  saving: boolean;
  error: string | null;
  onSubmit: (apiKey: string, accountId?: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const [accountId, setAccountId] = useState('');
  const keyInputId = useId();
  const accountInputId = useId();
  const canSubmit = Boolean(apiKey.trim()) && (!step.requiresAccountId || Boolean(accountId.trim()));

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit || saving) return;
    void onSubmit(apiKey.trim(), step.requiresAccountId ? accountId.trim() : undefined);
  };

  return (
    <form className={styles.keyForm} onSubmit={handleSubmit}>
      {step.requiresAccountId ? (
        <label className={styles.keyLabel} htmlFor={accountInputId}>
          <span>{uiText('lilkaFree.accountIdLabel')}</span>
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
        </label>
      ) : null}
      <label className={styles.keyLabel} htmlFor={keyInputId}>
        <span>{uiText('lilkaFree.apiKeyLabel', { name: step.displayName })}</span>
        <input
          id={keyInputId}
          className={INPUT_CLASS}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={uiText(step.configured ? 'lilkaFree.replaceKey' : 'lilkaFree.pasteKey')}
          disabled={saving}
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
        />
      </label>
      {error ? (
        <InlineStatus tone="error" compact>
          {error}
        </InlineStatus>
      ) : null}
      <Inline gap={6} justify="end">
        <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onCancel}>
          {uiText('common.cancel')}
        </Button>
        <Button type="submit" size="sm" variant="primary" disabled={saving || !canSubmit}>
          {saving ? uiText('lilkaFree.savingKey') : uiText('lilkaFree.saveKey')}
        </Button>
      </Inline>
    </form>
  );
}

function tileStatusLabel(step: FreeProviderStep): string {
  if (step.keyless) return uiText('lilkaFree.keylessReady');
  return uiText(step.configured ? 'lilkaFree.configured' : 'lilkaFree.pending');
}

function ProviderTileActions({
  step,
  editing,
  saving,
  onStartEdit,
  onCancelEdit,
}: {
  step: FreeProviderStep;
  editing: boolean;
  saving: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
}) {
  const editLabel = editing ? uiText('common.cancel') : uiText(step.configured ? 'lilkaFree.replaceKeyShort' : 'lilkaFree.enterKey');
  return (
    <div className={styles.tileActions}>
      <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => openExternalUrl(step.keyCreationUrl)}>
        {uiText('lilkaFree.openSite')}
      </Button>
      {!step.keyless && (
        <Button type="button" size="sm" variant={step.configured ? 'ghost' : 'default'} disabled={saving} onClick={editing ? onCancelEdit : onStartEdit}>
          {editLabel}
        </Button>
      )}
    </div>
  );
}

function ProviderTile({
  step,
  modelCount,
  editing,
  saving,
  error,
  onStartEdit,
  onCancelEdit,
  onSaveKey,
}: {
  step: FreeProviderStep;
  modelCount: number;
  editing: boolean;
  saving: boolean;
  error: string | null;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveKey: (apiKey: string, accountId?: string) => Promise<void>;
}) {
  const hint = step.configured ? null : providerHint(step.provider);
  return (
    <li className={step.configured ? styles.providerTile : `${styles.providerTile} ${styles.providerTilePending}`}>
      <div className={styles.tileHeader}>
        <span className={styles.tileTitle}>{step.displayName}</span>
        <div className={styles.tileBadges}>
          <Chip tone={step.configured ? 'ok' : 'default'}>{tileStatusLabel(step)}</Chip>
          {modelCount > 0 && <span className={styles.modelCount}>{uiText('lilkaFree.providerModelsCount', { count: modelCount })}</span>}
        </div>
      </div>
      {hint && (
        <Text as="span" size={11} tone="muted">
          {hint}
        </Text>
      )}
      <ProviderTileActions step={step} editing={editing} saving={saving} onStartEdit={onStartEdit} onCancelEdit={onCancelEdit} />
      {editing && <ProviderInlineKeyForm step={step} saving={saving} error={error} onSubmit={onSaveKey} onCancel={onCancelEdit} />}
    </li>
  );
}

export function LilkaFreeProvidersPanel({
  steps,
  modelCountsByProvider,
  setupDone,
  detailsRef,
  onOpenChange,
  onToggleSetupDone,
  onKeySaved,
}: {
  steps: readonly FreeProviderStep[];
  modelCountsByProvider: ReadonlyMap<string, number>;
  setupDone: boolean;
  detailsRef?: RefObject<HTMLDetailsElement | null>;
  onOpenChange?: (open: boolean) => void;
  onToggleSetupDone: (done: boolean) => void;
  onKeySaved: () => Promise<void>;
}) {
  const applyKey = trpc.freeSetupRouter.applyFreeApiKey.useMutation();
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [showPendingOverride, setShowPendingOverride] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const doneCheckboxId = useId();

  const readySteps = steps.filter((step) => step.configured);
  const pendingSteps = steps.filter((step) => !step.configured);
  const showPending = !setupDone || showPendingOverride;
  const visibleSteps = showPending ? [...readySteps, ...pendingSteps] : readySteps;
  const summaryStatus = setupDone ? uiText('lilkaFree.setupDoneBadge') : `${pendingSteps.length} ${uiText('lilkaFree.pending')}`;

  const handleSaveKey = async (provider: string, apiKey: string, accountId?: string) => {
    setSaveError(null);
    try {
      await applyKey.mutateAsync({ provider, apiKey, ...(accountId ? { accountId } : {}) });
      setEditingProvider(null);
      await onKeySaved();
    } catch (failure) {
      setSaveError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  if (steps.length === 0) return null;

  return (
    <details ref={detailsRef} className={styles.disclosure} onToggle={(event) => onOpenChange?.(event.currentTarget.open)}>
      <summary className={styles.summary}>
        <span className={styles.summaryLabel}>{uiText('lilkaFree.providersPanelSummary', { ready: readySteps.length, total: steps.length })}</span>
        <span className={styles.summaryStatus}>{summaryStatus}</span>
      </summary>
      <div className={styles.panelBody}>
        <div className={styles.controlsRow}>
          <label className={styles.doneToggle} htmlFor={doneCheckboxId}>
            <input id={doneCheckboxId} type="checkbox" checked={setupDone} onChange={(event) => onToggleSetupDone(event.target.checked)} />
            <span>{uiText('lilkaFree.markSetupDone')}</span>
          </label>
          {setupDone && pendingSteps.length > 0 ? (
            <Button type="button" size="sm" variant="ghost" onClick={() => setShowPendingOverride((current) => !current)}>
              {showPendingOverride ? uiText('lilkaFree.hidePending') : uiText('lilkaFree.showPending', { count: pendingSteps.length })}
            </Button>
          ) : null}
        </div>
        <ul className={styles.providerGrid}>
          {visibleSteps.map((step) => (
            <ProviderTile
              key={step.provider}
              step={step}
              modelCount={modelCountsByProvider.get(step.provider.toLowerCase()) ?? 0}
              editing={editingProvider === step.provider}
              saving={applyKey.isPending && editingProvider === step.provider}
              error={editingProvider === step.provider ? saveError : null}
              onStartEdit={() => {
                setSaveError(null);
                setEditingProvider(step.provider);
              }}
              onCancelEdit={() => {
                setSaveError(null);
                setEditingProvider(null);
              }}
              onSaveKey={(apiKey, accountId) => handleSaveKey(step.provider, apiKey, accountId)}
            />
          ))}
        </ul>
      </div>
    </details>
  );
}
