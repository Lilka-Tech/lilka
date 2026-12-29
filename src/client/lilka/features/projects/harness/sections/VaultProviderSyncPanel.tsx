import { type FormEvent, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip, type ChipTone } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type {
  VaultFieldSummary,
  VaultItemSummary,
  VaultProviderHealth,
  VaultProviderHealthStatus,
  VaultSummary,
} from '@/shared/vault-providers/vault-provider.types';
import type { VaultProviderConfig } from '@/shared/vault-providers/vault-provider-config.schema';
import styles from './VaultProviderSyncPanel.module.css';

type SyncStatusKind = 'synced' | 'missing_local' | 'unmapped_local' | 'missing_mapping';
type VaultRouter = NonNullable<typeof trpc.vaultProviderRouter>;
type SyncEntry = { key: string; ref?: string; hasLocalValue: boolean; status: SyncStatusKind };

// biome-ignore-start lint/style/useNamingConvention: Keys mirror persisted vault provider and sync status enum values.
const STATUS_CHIP_TONES: Record<VaultProviderHealthStatus, ChipTone> = {
  ready: 'ok',
  locked: 'run',
  not_installed: 'default',
  desktop_integration_disabled: 'default',
  error: 'err',
};

const ENTRY_STATUS_TONES: Record<SyncStatusKind, ChipTone> = {
  synced: 'ok',
  missing_local: 'run',
  unmapped_local: 'default',
  missing_mapping: 'default',
};
// biome-ignore-end lint/style/useNamingConvention: Keys mirror persisted vault provider and sync status enum values.

function providerStatusLabel(status: VaultProviderHealthStatus): string {
  return uiText(`vaultProviders.status.${status}` as 'vaultProviders.status.ready');
}

function entryStatusLabel(status: SyncStatusKind): string {
  return uiText(`vaultProviders.sync.status.${status}` as 'vaultProviders.sync.status.synced');
}

function extractSavedStrings(config?: VaultProviderConfig) {
  return {
    account: typeof config?.account === 'string' ? config.account : '',
    defaultVault: typeof config?.default_vault === 'string' ? config.default_vault : '',
    binaryPath: typeof config?.binary_path === 'string' ? config.binary_path : '',
  };
}

function callInvalidate(fn?: () => unknown): void {
  if (typeof fn === 'function') void fn();
}

function ProviderStatusNotice({ status }: { status: VaultProviderHealthStatus }) {
  if (status === 'not_installed') {
    return (
      <InlineStatus compact tone="info">
        {uiText('vaultProviders.setup.notInstalled')}
      </InlineStatus>
    );
  }
  if (status === 'desktop_integration_disabled') {
    return (
      <InlineStatus compact tone="info">
        {uiText('vaultProviders.setup.desktopDisabled')}
      </InlineStatus>
    );
  }
  return null;
}

function ProviderConfigSelectors({
  accounts,
  vaults,
  accountValue,
  vaultValue,
  saving,
  onAccountChange,
  onVaultChange,
  onLoadVaults,
  onSave,
}: {
  accounts: VaultProviderHealth['accounts'];
  vaults: VaultSummary[];
  accountValue: string;
  vaultValue: string;
  saving: boolean;
  onAccountChange: (value: string) => void;
  onVaultChange: (value: string) => void;
  onLoadVaults: () => void;
  onSave: () => void;
}) {
  return (
    <div className={styles.controlsRow}>
      {accounts && accounts.length > 0 ? (
        <label className={styles.selectField}>
          <span className={styles.fieldLabel}>{uiText('vaultProviders.account')}</span>
          <select className={styles.select} value={accountValue} onChange={(event) => onAccountChange(event.target.value)}>
            <option value="">Default</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.shorthand || acc.id}>
                {acc.email || acc.shorthand || acc.url || acc.id}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={styles.selectField}>
        <span className={styles.fieldLabel}>{uiText('vaultProviders.defaultVault')}</span>
        <select className={styles.select} value={vaultValue} onFocus={onLoadVaults} onChange={(event) => onVaultChange(event.target.value)}>
          <option value="">{uiText('vaultProviders.allVaults')}</option>
          {vaults.map((vault) => (
            <option key={vault.id} value={vault.id}>
              {vault.name}
            </option>
          ))}
        </select>
      </label>
      <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onSave}>
        <Icon name="Save" className={styles.iconSmall} />
        {uiText('vaultProviders.saveConfig')}
      </Button>
    </div>
  );
}

function ProviderConnectionCard({
  provider,
  savedConfig,
  vaults,
  saving,
  onRefresh,
  onLoadVaults,
  onSaveConfig,
}: {
  provider: VaultProviderHealth;
  savedConfig?: VaultProviderConfig;
  vaults: VaultSummary[];
  saving: boolean;
  onRefresh: () => void;
  onLoadVaults: () => void;
  onSaveConfig: (enabled: boolean, account: string, defaultVault: string, binaryPath: string) => void;
}) {
  const saved = extractSavedStrings(savedConfig);
  const [selectedAccount, setSelectedAccount] = useState('');
  const [defaultVaultDraft, setDefaultVaultDraft] = useState('');
  const accountValue = selectedAccount || saved.account;
  const vaultValue = defaultVaultDraft || saved.defaultVault;

  return (
    <div className={styles.providerCard}>
      <div className={styles.providerHeader}>
        <div className={styles.providerTitle}>
          <Icon name="Lock" className={styles.iconSmall} />
          <strong>{provider.label}</strong>
          {provider.version ? <span className={styles.providerMeta}>op v{provider.version}</span> : null}
        </div>
        <Inline gap={6} wrap>
          <Button type="button" size="sm" variant="ghost" onClick={onRefresh}>
            <Icon name="Refresh" className={styles.iconSmall} />
            {uiText('vaultProviders.testConnection')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={provider.enabled ? 'ghost' : 'primary'}
            disabled={saving}
            onClick={() => onSaveConfig(!provider.enabled, accountValue, vaultValue, saved.binaryPath)}
          >
            {provider.enabled ? uiText('vaultProviders.disable') : uiText('vaultProviders.enable')}
          </Button>
        </Inline>
      </div>
      <ProviderStatusNotice status={provider.status} />
      {provider.status === 'ready' ? (
        <ProviderConfigSelectors
          accounts={provider.accounts}
          vaults={vaults}
          accountValue={accountValue}
          vaultValue={vaultValue}
          saving={saving}
          onAccountChange={setSelectedAccount}
          onVaultChange={setDefaultVaultDraft}
          onLoadVaults={onLoadVaults}
          onSave={() => onSaveConfig(provider.enabled, accountValue, vaultValue, saved.binaryPath)}
        />
      ) : null}
    </div>
  );
}

function VaultCascadePickers({
  vaults,
  items,
  fields,
  selectedVaultId,
  selectedItemId,
  onLoadVaults,
  onSelectVault,
  onSelectItem,
  onPickReference,
}: {
  vaults: VaultSummary[];
  items: VaultItemSummary[];
  fields: VaultFieldSummary[];
  selectedVaultId: string;
  selectedItemId: string;
  onLoadVaults: () => void;
  onSelectVault: (vaultId: string) => void;
  onSelectItem: (itemId: string) => void;
  onPickReference: (ref: string) => void;
}) {
  return (
    <div className={styles.controlsRow}>
      <Button type="button" size="sm" variant="ghost" onClick={onLoadVaults}>
        <Icon name="Search" className={styles.iconSmall} />
        {uiText('vaultProviders.sync.loadVaults')}
      </Button>
      {vaults.length > 0 ? (
        <select
          className={styles.select}
          aria-label={uiText('vaultProviders.sync.pickVault')}
          value={selectedVaultId}
          onChange={(e) => onSelectVault(e.target.value)}
        >
          <option value="">{uiText('vaultProviders.sync.pickVault')}</option>
          {vaults.map((vault) => (
            <option key={vault.id} value={vault.id}>
              {vault.name}
            </option>
          ))}
        </select>
      ) : null}
      {items.length > 0 ? (
        <select
          className={styles.select}
          aria-label={uiText('vaultProviders.sync.pickItem')}
          value={selectedItemId}
          onChange={(e) => onSelectItem(e.target.value)}
        >
          <option value="">{uiText('vaultProviders.sync.pickItem')}</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      ) : null}
      {fields.length > 0 ? (
        <select
          className={styles.select}
          aria-label={uiText('vaultProviders.sync.pickField')}
          defaultValue=""
          onChange={(event) => {
            if (event.target.value) onPickReference(event.target.value);
          }}
        >
          <option value="">{uiText('vaultProviders.sync.pickField')}</option>
          {fields
            .filter((field) => Boolean(field.reference))
            .map((field) => (
              <option key={field.id} value={field.reference}>
                {field.section ? `${field.section} / ${field.label}` : field.label}
              </option>
            ))}
        </select>
      ) : null}
    </div>
  );
}

function BindSecretForm({
  target,
  providerReady,
  vaults,
  items,
  fields,
  selectedVaultId,
  selectedItemId,
  pending,
  onChange,
  onLoadVaults,
  onSelectVault,
  onSelectItem,
  onSubmit,
  onCancel,
}: {
  target: { key: string; ref: string };
  providerReady: boolean;
  vaults: VaultSummary[];
  items: VaultItemSummary[];
  fields: VaultFieldSummary[];
  selectedVaultId: string;
  selectedItemId: string;
  pending: boolean;
  onChange: (next: { key: string; ref: string }) => void;
  onLoadVaults: () => void;
  onSelectVault: (vaultId: string) => void;
  onSelectItem: (itemId: string) => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
}) {
  return (
    <form className={styles.inlineForm} onSubmit={onSubmit}>
      <strong>{uiText('vaultProviders.sync.newBindingTitle')}</strong>
      <div className={styles.controlsRow}>
        <label className={styles.selectField}>
          <span className={styles.fieldLabel}>{uiText('vaultProviders.sync.keyLabel')}</span>
          <input
            className={`${styles.input} ${styles.mono}`}
            value={target.key}
            onChange={(event) => onChange({ ...target, key: event.target.value })}
            placeholder="OPENAI_API_KEY"
            autoComplete="off"
          />
        </label>
        <label className={styles.selectField} style={{ flex: '2 1 260px' }}>
          <span className={styles.fieldLabel}>{uiText('vaultProviders.sync.refLabel')}</span>
          <input
            className={`${styles.input} ${styles.mono}`}
            value={target.ref}
            onChange={(event) => onChange({ ...target, ref: event.target.value })}
            placeholder={uiText('vaultProviders.sync.refPlaceholder')}
            autoComplete="off"
          />
        </label>
      </div>
      {providerReady ? (
        <VaultCascadePickers
          vaults={vaults}
          items={items}
          fields={fields}
          selectedVaultId={selectedVaultId}
          selectedItemId={selectedItemId}
          onLoadVaults={onLoadVaults}
          onSelectVault={onSelectVault}
          onSelectItem={onSelectItem}
          onPickReference={(ref) => onChange({ ...target, ref })}
        />
      ) : null}
      <Inline gap={6}>
        <Button type="submit" size="sm" variant="primary" disabled={pending || !target.key.trim() || !target.ref.trim()}>
          {uiText('vaultProviders.sync.saveBinding')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {uiText('vaultProviders.sync.cancel')}
        </Button>
      </Inline>
    </form>
  );
}

function PushSecretForm({
  target,
  vaults,
  pending,
  onChange,
  onLoadVaults,
  onSubmit,
  onCancel,
}: {
  target: { key: string; itemTitle: string; vaultId: string };
  vaults: VaultSummary[];
  pending: boolean;
  onChange: (next: { key: string; itemTitle: string; vaultId: string }) => void;
  onLoadVaults: () => void;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
}) {
  return (
    <form className={styles.inlineForm} onSubmit={onSubmit}>
      <strong>{uiText('vaultProviders.sync.pushTitle', { key: target.key })}</strong>
      <div className={styles.controlsRow}>
        <label className={styles.selectField}>
          <span className={styles.fieldLabel}>{uiText('vaultProviders.sync.pickVault')}</span>
          <select className={styles.select} value={target.vaultId} onFocus={onLoadVaults} onChange={(e) => onChange({ ...target, vaultId: e.target.value })}>
            <option value="">{uiText('vaultProviders.sync.pickVault')}</option>
            {vaults.map((vault) => (
              <option key={vault.id} value={vault.id}>
                {vault.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.selectField}>
          <span className={styles.fieldLabel}>{uiText('vaultProviders.sync.itemTitle')}</span>
          <input className={styles.input} value={target.itemTitle} onChange={(e) => onChange({ ...target, itemTitle: e.target.value })} />
        </label>
      </div>
      <Inline gap={6}>
        <Button type="submit" size="sm" variant="primary" disabled={pending || !target.vaultId}>
          {uiText('vaultProviders.sync.pushConfirm')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {uiText('vaultProviders.sync.cancel')}
        </Button>
      </Inline>
    </form>
  );
}

function SyncEntryList({
  projectId,
  entries,
  primaryProviderEnabled,
  savedDefaultVault,
  unbindPending,
  onBind,
  onPush,
  onUnbind,
}: {
  projectId: string;
  entries: SyncEntry[];
  primaryProviderEnabled: boolean;
  savedDefaultVault: string;
  unbindPending: boolean;
  onBind: (target: { key: string; ref: string }) => void;
  onPush: (target: { key: string; itemTitle: string; vaultId: string }) => void;
  onUnbind: (key: string) => void;
}) {
  if (entries.length === 0) {
    return (
      <div className={styles.emptyState}>
        <InlineStatus compact>{uiText('vaultProviders.sync.empty')}</InlineStatus>
      </div>
    );
  }
  return (
    <ul className={styles.entryList} data-project-id={projectId}>
      {entries.map((entry) => (
        <li key={entry.key} className={styles.entryRow}>
          <div className={styles.entryMain}>
            <Inline gap={6} wrap>
              <span className={styles.entryKey}>{entry.key}</span>
              <Chip tone={ENTRY_STATUS_TONES[entry.status]}>{entryStatusLabel(entry.status)}</Chip>
            </Inline>
            {entry.ref ? <span className={styles.entryRef}>{entry.ref}</span> : null}
          </div>
          <Inline gap={4} wrap>
            <Button type="button" size="sm" variant="ghost" onClick={() => onBind({ key: entry.key, ref: entry.ref ?? '' })}>
              <Icon name="Link" className={styles.iconSmall} />
              {uiText('vaultProviders.sync.bind')}
            </Button>
            {entry.hasLocalValue && primaryProviderEnabled ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => onPush({ key: entry.key, itemTitle: entry.key, vaultId: savedDefaultVault })}>
                <Icon name="Send" className={styles.iconSmall} />
                {uiText('vaultProviders.sync.push')}
              </Button>
            ) : null}
            {entry.ref ? (
              <Button type="button" size="sm" variant="ghost" disabled={unbindPending} onClick={() => onUnbind(entry.key)}>
                <Icon name="Trash" className={styles.iconSmall} />
                {uiText('vaultProviders.sync.unbind')}
              </Button>
            ) : null}
          </Inline>
        </li>
      ))}
    </ul>
  );
}

function useVaultPickerQueries(router: VaultRouter, providerId: string | undefined, loadEnabled: boolean, vaultId: string, itemId: string) {
  const vaultsQuery = router.listVaults.useQuery({ providerId }, { enabled: loadEnabled && Boolean(providerId) });
  const itemsQuery = router.listVaultItems.useQuery({ providerId, vaultId: vaultId || undefined }, { enabled: loadEnabled && Boolean(vaultId) });
  const fieldsQuery = router.listItemFields.useQuery({ providerId, itemId, vaultId: vaultId || undefined }, { enabled: loadEnabled && Boolean(itemId) });
  return {
    vaults: vaultsQuery.data ?? [],
    items: itemsQuery.data ?? [],
    fields: fieldsQuery.data ?? [],
  };
}

function useVaultProviderSyncData(router: VaultRouter, projectId: string, loadEnabled: boolean, selectedVaultId: string, selectedItemId: string) {
  const statusesQuery = router.getProviderStatuses.useQuery(undefined, { staleTime: 10_000 });
  const syncStatusQuery = router.getProjectSyncStatus.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const primaryProvider = statusesQuery.data?.providers?.[0] ?? null;
  const savedPrimaryConfig = statusesQuery.data?.config?.providers?.find((p) => p.id === primaryProvider?.providerId);
  const picker = useVaultPickerQueries(router, primaryProvider?.providerId, loadEnabled, selectedVaultId, selectedItemId);
  return { statusesQuery, primaryProvider, savedPrimaryConfig, syncData: syncStatusQuery.data, ...picker };
}

function useVaultProviderMutations(
  router: VaultRouter,
  onFeedback: (feedback: { tone: 'ok' | 'error' | 'info'; message: string }) => void,
  onClearBind: () => void,
  onClearPush: () => void,
) {
  const utils = trpc.useUtils();
  const invalidateAll = () => {
    const vp = utils.vaultProviderRouter;
    const ls = utils.localSecretRouter;
    callInvalidate(vp?.getProviderStatuses?.invalidate);
    callInvalidate(vp?.getProjectSyncStatus?.invalidate);
    callInvalidate(ls?.listUserProjectSecrets?.invalidate);
    callInvalidate(ls?.getProjectEnvInfo?.invalidate);
    callInvalidate(ls?.queryScopedSecretsStatus?.invalidate);
  };
  const onError = (error: { message: string }) => onFeedback({ tone: 'error', message: error.message });
  return {
    saveConfigMutation: router.saveProviderConfig.useMutation({
      onSuccess: () => {
        invalidateAll();
        onFeedback({ tone: 'ok', message: uiText('vaultProviders.saveConfig') });
      },
      onError,
    }),
    pullMutation: router.pullProjectSecrets.useMutation({
      onSuccess: (result) => {
        invalidateAll();
        const hasPulled = result.pulledKeys.length > 0;
        onFeedback({
          tone: hasPulled ? 'ok' : 'info',
          message: hasPulled ? uiText('vaultProviders.sync.pullResult', { count: result.pulledKeys.length }) : uiText('vaultProviders.sync.pullEmpty'),
        });
      },
      onError,
    }),
    bindMutation: router.bindProjectSecret.useMutation({
      onSuccess: () => {
        onClearBind();
        invalidateAll();
      },
      onError,
    }),
    unbindMutation: router.unbindProjectSecret.useMutation({ onSuccess: invalidateAll, onError }),
    pushMutation: router.pushProjectSecret.useMutation({
      onSuccess: () => {
        onClearPush();
        invalidateAll();
      },
      onError,
    }),
  };
}

function ManifestSyncToolbar({
  manifestPath,
  canPull,
  pullPending,
  onPull,
  onOpenNewBind,
}: {
  manifestPath?: string;
  canPull: boolean;
  pullPending: boolean;
  onPull: () => void;
  onOpenNewBind: () => void;
}) {
  return (
    <div className={styles.inlineForm}>
      {manifestPath ? <div className={`${editorialStyles.scopePath} ${styles.scopePath}`}>{manifestPath}</div> : null}
      <Inline gap={8} wrap>
        <Button type="button" size="sm" variant="primary" disabled={pullPending || !canPull} onClick={onPull}>
          <Icon name="Download" className={styles.iconSmall} />
          {pullPending ? uiText('vaultProviders.sync.pulling') : uiText('vaultProviders.sync.pullAll')}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onOpenNewBind}>
          <Icon name="Plus" className={styles.iconSmall} />
          {uiText('vaultProviders.sync.bind')}
        </Button>
      </Inline>
    </div>
  );
}

function ManifestSyncSection(props: {
  projectId: string;
  manifestPath?: string;
  counts?: { synced: number; missingLocal: number; unmappedLocal: number };
  entries: SyncEntry[];
  primaryProvider: VaultProviderHealth | null;
  savedDefaultVault: string;
  vaults: VaultSummary[];
  items: VaultItemSummary[];
  fields: VaultFieldSummary[];
  selectedVaultId: string;
  selectedItemId: string;
  bindTarget: { key: string; ref: string } | null;
  pushTarget: { key: string; itemTitle: string; vaultId: string } | null;
  pullPending: boolean;
  bindPending: boolean;
  pushPending: boolean;
  unbindPending: boolean;
  onPull: () => void;
  onSetBind: (target: { key: string; ref: string } | null) => void;
  onSetPush: (target: { key: string; itemTitle: string; vaultId: string } | null) => void;
  onLoadVaults: () => void;
  onSelectVault: (vaultId: string) => void;
  onSelectItem: (itemId: string) => void;
  onBindSubmit: (event: FormEvent) => void;
  onPushSubmit: (event: FormEvent) => void;
  onUnbind: (key: string) => void;
}) {
  const canPull = Boolean(props.primaryProvider?.enabled && props.entries.some((entry) => Boolean(entry.ref)));
  const badge = props.counts ? (
    <Chip className="lk-mono" tone="default">
      {uiText('vaultProviders.sync.counts', props.counts)}
    </Chip>
  ) : null;

  return (
    <EditorialPanel eyebrow=".agents/secrets.yaml" title={uiText('vaultProviders.sync.title')} badge={badge} flush>
      <ManifestSyncToolbar
        manifestPath={props.manifestPath}
        canPull={canPull}
        pullPending={props.pullPending}
        onPull={props.onPull}
        onOpenNewBind={() => {
          props.onSetPush(null);
          props.onSetBind({ key: '', ref: '' });
        }}
      />
      {props.bindTarget ? (
        <BindSecretForm
          target={props.bindTarget}
          providerReady={props.primaryProvider?.status === 'ready'}
          vaults={props.vaults}
          items={props.items}
          fields={props.fields}
          selectedVaultId={props.selectedVaultId}
          selectedItemId={props.selectedItemId}
          pending={props.bindPending}
          onChange={props.onSetBind}
          onLoadVaults={props.onLoadVaults}
          onSelectVault={props.onSelectVault}
          onSelectItem={props.onSelectItem}
          onSubmit={props.onBindSubmit}
          onCancel={() => props.onSetBind(null)}
        />
      ) : null}
      {props.pushTarget ? (
        <PushSecretForm
          target={props.pushTarget}
          vaults={props.vaults}
          pending={props.pushPending}
          onChange={props.onSetPush}
          onLoadVaults={props.onLoadVaults}
          onSubmit={props.onPushSubmit}
          onCancel={() => props.onSetPush(null)}
        />
      ) : null}
      <SyncEntryList
        projectId={props.projectId}
        entries={props.entries}
        primaryProviderEnabled={Boolean(props.primaryProvider?.enabled)}
        savedDefaultVault={props.savedDefaultVault}
        unbindPending={props.unbindPending}
        onBind={(target) => {
          props.onSetPush(null);
          props.onSetBind(target);
        }}
        onPush={(target) => {
          props.onSetBind(null);
          props.onLoadVaults();
          props.onSetPush(target);
        }}
        onUnbind={props.onUnbind}
      />
    </EditorialPanel>
  );
}

export function VaultProviderSyncPanel({ projectId }: { projectId: string }) {
  const router = trpc.vaultProviderRouter;
  if (!router) return null;
  return <VaultProviderSyncPanelInner projectId={projectId} router={router} />;
}

function VaultProviderSyncPanelInner({ projectId, router }: { projectId: string; router: VaultRouter }) {
  const [loadVaultsEnabled, setLoadVaultsEnabled] = useState(false);
  const [selectedVaultId, setSelectedVaultId] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error' | 'info'; message: string } | null>(null);
  const [bindTarget, setBindTarget] = useState<{ key: string; ref: string } | null>(null);
  const [pushTarget, setPushTarget] = useState<{ key: string; itemTitle: string; vaultId: string } | null>(null);

  const data = useVaultProviderSyncData(router, projectId, loadVaultsEnabled, selectedVaultId, selectedItemId);
  const mutations = useVaultProviderMutations(
    router,
    setFeedback,
    () => setBindTarget(null),
    () => setPushTarget(null),
  );
  const savedDefaultVault = extractSavedStrings(data.savedPrimaryConfig).defaultVault;
  const provider = data.primaryProvider;

  const handleSaveConfig = (enabled: boolean, account: string, defaultVault: string, binaryPath: string) => {
    if (!provider) return;
    mutations.saveConfigMutation.mutate({
      provider: {
        id: provider.providerId,
        type: provider.type,
        label: provider.label,
        enabled,
        ...(account ? { account } : {}),
        // biome-ignore lint/style/useNamingConvention: DotAgents YAML schema uses snake_case field names.
        ...(defaultVault ? { default_vault: defaultVault } : {}),
        // biome-ignore lint/style/useNamingConvention: DotAgents YAML schema uses snake_case field names.
        ...(binaryPath ? { binary_path: binaryPath } : {}),
      },
      setAsDefaultEnv: enabled,
      setAsDefaultBrowser: enabled,
    });
  };

  const handleBindSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!bindTarget?.key.trim() || !bindTarget.ref.trim()) return;
    mutations.bindMutation.mutate({ projectId, key: bindTarget.key.trim(), ref: bindTarget.ref.trim(), provider: provider?.providerId, required: true });
  };

  const handlePushSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!pushTarget?.vaultId) return;
    mutations.pushMutation.mutate({
      projectId,
      key: pushTarget.key,
      providerId: provider?.providerId,
      vaultId: pushTarget.vaultId,
      itemTitle: pushTarget.itemTitle.trim() || pushTarget.key,
      fieldLabel: pushTarget.key,
    });
  };

  return (
    <div className={styles.stack} data-testid="vault-provider-sync-panel">
      <EditorialPanel
        eyebrow="Vault Providers"
        title={uiText('vaultProviders.title')}
        description={uiText('vaultProviders.description')}
        badge={provider ? <Chip tone={STATUS_CHIP_TONES[provider.status]}>{providerStatusLabel(provider.status)}</Chip> : null}
      >
        {provider ? (
          <ProviderConnectionCard
            provider={provider}
            savedConfig={data.savedPrimaryConfig}
            vaults={data.vaults}
            saving={mutations.saveConfigMutation.isPending}
            onRefresh={() => void data.statusesQuery.refetch()}
            onLoadVaults={() => setLoadVaultsEnabled(true)}
            onSaveConfig={handleSaveConfig}
          />
        ) : null}
        {feedback ? (
          <InlineStatus compact tone={feedback.tone === 'ok' ? 'info' : feedback.tone}>
            {feedback.message}
          </InlineStatus>
        ) : null}
      </EditorialPanel>
      <ManifestSyncSection
        projectId={projectId}
        manifestPath={data.syncData?.manifestPath}
        counts={data.syncData?.counts}
        entries={data.syncData?.entries ?? []}
        primaryProvider={provider}
        savedDefaultVault={savedDefaultVault}
        vaults={data.vaults}
        items={data.items}
        fields={data.fields}
        selectedVaultId={selectedVaultId}
        selectedItemId={selectedItemId}
        bindTarget={bindTarget}
        pushTarget={pushTarget}
        pullPending={mutations.pullMutation.isPending}
        bindPending={mutations.bindMutation.isPending}
        pushPending={mutations.pushMutation.isPending}
        unbindPending={mutations.unbindMutation.isPending}
        onPull={() => mutations.pullMutation.mutate({ projectId })}
        onSetBind={setBindTarget}
        onSetPush={setPushTarget}
        onLoadVaults={() => setLoadVaultsEnabled(true)}
        onSelectVault={(vaultId) => {
          setSelectedVaultId(vaultId);
          setSelectedItemId('');
        }}
        onSelectItem={setSelectedItemId}
        onBindSubmit={handleBindSubmit}
        onPushSubmit={handlePushSubmit}
        onUnbind={(key) => mutations.unbindMutation.mutate({ projectId, key })}
      />
    </div>
  );
}
