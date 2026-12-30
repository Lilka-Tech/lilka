import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS } from '@/client/lilka/components/molecules/inputStyle';
import { Dialog } from '@/client/lilka/components/ui/dialog';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { ProviderBrandIcon } from '@/client/lilka/features/console/components/ProviderBrandIcon';
import frame from '@/client/lilka/features/console/consolePageFrame.module.css';
import { providerDisplayName as sharedProviderDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import styles from './ProvidersTab.module.css';
import { providerDiagnosticCopy } from './provider-diagnostic-copy';
import {
  computeProviderKpis,
  filterProviders,
  isKeylessFreeProvider,
  isLocalProvider,
  isSystemProvider,
  isTestingEnvironmentProvider,
  type ProviderStatusFilter,
  type ProviderTypeFilter,
  providerHasAuth,
  sortProvidersForDisplay,
} from './providers-catalog-helpers';

type AuthFieldTarget = 'header' | 'query' | 'body';

type AuthFieldDraft = {
  id: string;
  target: AuthFieldTarget;
  name: string;
  value: string;
  prefix: string;
  configured: boolean;
  preserveValueFrom?: { target: AuthFieldTarget; name: string };
};

type ProviderDraft = {
  name: string;
  baseUrl: string;
  apiKey: string;
  credentials: Array<{
    id: string;
    name: string;
    apiKey: string;
    configured?: boolean;
  }>;
  authFields: AuthFieldDraft[];
  billingMode: ProviderBillingMode;
};

type ProviderListItem = {
  id: string;
  name: string;
  baseUrl: string;
  billingMode: ProviderBillingMode;
  hasApiKey?: boolean;
  credentials?: Array<{ id: string; name: string; configured: boolean }>;
  authFields?: Array<{
    target: AuthFieldTarget;
    name: string;
    prefix?: string | null;
    configured: boolean;
  }> | null;
};

type ProviderTestResult = {
  credentialId?: string;
  ok: boolean;
  error?: string | null;
  modelCount?: number;
};

const DEFAULT_VISIBLE_PROVIDERS = 16;

function providerDisplayName(name: string): string {
  if (name === ProviderName.TYPESAFE) return 'TypeSafe (Jev System One)';
  if (name === ProviderName.LILKA_FREE) return 'Lilka Free';
  return sharedProviderDisplayName(name);
}

const createAuthFieldDraft = (field?: Partial<AuthFieldDraft>): AuthFieldDraft => ({
  id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
  target: field?.target ?? 'header',
  name: field?.name ?? '',
  value: field?.value ?? '',
  prefix: field?.prefix ?? '',
  configured: field?.configured ?? false,
});

const emptyDraft = (): ProviderDraft => ({
  name: '',
  baseUrl: '',
  apiKey: '',
  credentials: [],
  authFields: [
    createAuthFieldDraft({
      target: 'header',
      name: 'Authorization',
      value: '',
      prefix: 'Bearer ',
    }),
  ],
  billingMode: ProviderBillingMode.UNKNOWN,
});

const normalizeAuthFields = (fields: AuthFieldDraft[]) =>
  fields
    .filter((field) => field.name.trim() && field.value.trim())
    .map((field) => ({
      target: field.target,
      name: field.name.trim(),
      value: field.value,
      ...(field.prefix ? { prefix: field.prefix } : {}),
    }));

const normalizeEditedAuthFields = (fields: AuthFieldDraft[]) =>
  fields
    .filter((field) => field.name.trim() && (field.value.trim() || field.preserveValueFrom))
    .map((field) => ({
      target: field.target,
      name: field.name.trim(),
      ...(field.value.trim() ? { value: field.value } : { preserveValueFrom: field.preserveValueFrom }),
      prefix: field.prefix,
    }));

const canTestProvider = (provider: ProviderListItem) =>
  providerHasAuth(provider) || isLocalProvider(provider.name, provider.billingMode) || isKeylessFreeProvider(provider.name);

function ProviderBadges({ provider, hasAuth }: { provider: ProviderListItem; hasAuth: boolean }) {
  const local = isLocalProvider(provider.name, provider.billingMode);
  const keylessFree = isKeylessFreeProvider(provider.name);
  const testingEnv = isTestingEnvironmentProvider(provider);

  const primaryBadge = hasAuth ? (
    <span className={`${styles.statusBadge} ${styles.badgeOk}`}>
      <span className={styles.dotOk} aria-hidden="true" />
      {uiText('components.authentication.configured.48df4a')}
    </span>
  ) : local ? (
    <span className={`${styles.statusBadge} ${styles.badgeLocal}`}>
      <span className={styles.dotLocal} aria-hidden="true" />
      {uiText('console.local.no.billing.7739d4')}
    </span>
  ) : keylessFree ? (
    <span className={`${styles.statusBadge} ${styles.badgeOk}`}>
      <span className={styles.dotOk} aria-hidden="true" />
      {uiText('lilkaFree.keylessReady')}
    </span>
  ) : provider.billingMode === ProviderBillingMode.ENTERPRISE ? (
    <Chip tone="accent">{uiText('usage.billing.enterprise')}</Chip>
  ) : provider.billingMode === ProviderBillingMode.SUBSCRIPTION ? (
    <Chip tone="info">{uiText('usage.billing.subscription')}</Chip>
  ) : provider.billingMode === ProviderBillingMode.FREE ? (
    <span className={`${styles.statusBadge} ${styles.badgeOk}`}>
      <span className={styles.dotOk} aria-hidden="true" />
      {uiText('usage.billing.free')}
    </span>
  ) : null;

  return (
    <span className={styles.badgesCell}>
      {testingEnv ? <span className={`${styles.statusBadge} ${styles.badgeNeutral}`}>{uiText('providers.badge.testingEnv')}</span> : null}
      {primaryBadge}
    </span>
  );
}

function ProviderTestStatus({ result }: { result?: ProviderTestResult }) {
  if (!result) return null;
  const message = result.ok
    ? uiText('console.models.d910d3', { value0: result.modelCount ?? 0 })
    : providerDiagnosticCopy(result.error ?? uiText('console.provider.test.failed.try.again.4a937c'));
  return (
    <InlineStatus tone={result.ok ? 'success' : 'error'} compact>
      {message}
    </InlineStatus>
  );
}

function ProviderRow({
  provider,
  isTesting,
  testResult,
  removePending,
  onTest,
  onEdit,
  onRemove,
}: {
  provider: ProviderListItem;
  isTesting: boolean;
  testResult?: ProviderTestResult;
  removePending: boolean;
  onTest: (credentialId?: string) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const [credentialId, setCredentialId] = useState('');
  const hasAuth = providerHasAuth(provider);
  const systemProvider = isSystemProvider(provider.name);
  const local = isLocalProvider(provider.name, provider.billingMode);
  const keylessFree = isKeylessFreeProvider(provider.name);
  const showTest = canTestProvider(provider);
  const hasPrimary = Boolean(provider.hasApiKey || provider.authFields?.some((field) => field.configured) || local || keylessFree);
  const selectedAvailable = !credentialId
    ? hasPrimary
    : Boolean(provider.credentials?.some((credential) => credential.id === credentialId && credential.configured));
  const activeResult = testResult?.credentialId === (credentialId || undefined) ? testResult : undefined;
  const label = providerDisplayName(provider.name);

  return (
    <article className={styles.providerRow} aria-label={label}>
      <div className={styles.identityCell}>
        <ProviderBrandIcon name={provider.name} isLocal={local} isCustom={!systemProvider} />
        <div className={styles.identityText}>
          <div className={styles.nameRow}>
            <span className={styles.providerName} title={label}>
              {label}
            </span>
            {!systemProvider ? <span className={styles.customTag}>{uiText('providers.badge.custom')}</span> : null}
          </div>
          {provider.baseUrl ? (
            <span className={styles.baseUrl} title={provider.baseUrl}>
              {provider.baseUrl}
            </span>
          ) : null}
        </div>
      </div>

      <div className={styles.centerCell}>
        {activeResult ? <ProviderTestStatus result={activeResult} /> : <span className={styles.centerSpacer} aria-hidden="true" />}
      </div>

      <ProviderBadges provider={provider} hasAuth={hasAuth} />

      <div className={styles.actionsCell}>
        {provider.credentials?.length ? (
          <select
            className={`lk-select lk-control-compact ${styles.credentialSelect}`}
            aria-label={`Chave para testar ${label}`}
            value={credentialId}
            disabled={isTesting}
            onChange={(event) => setCredentialId(event.target.value)}
          >
            <option value="" disabled={!hasPrimary}>
              {hasPrimary ? 'Chave principal' : 'Selecione uma chave…'}
            </option>
            {provider.credentials.map((credential) => (
              <option key={credential.id} value={credential.id} disabled={!credential.configured}>
                {credential.name}
              </option>
            ))}
          </select>
        ) : null}
        {showTest ? (
          <Button variant="default" size="sm" disabled={isTesting || !selectedAvailable} onClick={() => onTest(credentialId || undefined)}>
            {isTesting ? uiText('components.testing.982c61') : credentialId ? 'Testar e sincronizar' : uiText('components.test.25b9d5')}
          </Button>
        ) : null}
        <Button variant={hasAuth || keylessFree ? 'ghost' : 'default'} size="sm" className={styles.editBtn} onClick={onEdit}>
          {hasAuth || keylessFree ? uiText('chat.edit.2b5f23') : uiText('console.add.api.key.5f9528')}
        </Button>
        <div className={styles.deleteSlot}>
          {!systemProvider ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label={uiText('console.delete.provider.e43ea5', { value0: provider.name })}
              disabled={removePending}
              onClick={onRemove}
            >
              <Icon name="Trash" size="sm" />
            </Button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function ProvidersTab({ focusNewProviderSignal = 0 }: { focusNewProviderSignal?: number } = {}) {
  const utils = trpc.useUtils();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const invalidateUsageQueries = () => {
    void utils.usageRouter.getDashboard.invalidate();
    void utils.usageRouter.listSubscriptions.invalidate();
    void utils.usageRouter.getQuotas.invalidate();
  };
  const create = trpc.providerRouter.createProvider.useMutation({
    onSuccess: () => {
      void utils.providerRouter.queryProviders.invalidate();
      invalidateUsageQueries();
    },
  });
  const update = trpc.providerRouter.updateProvider.useMutation({
    onSuccess: () => {
      void utils.providerRouter.queryProviders.invalidate();
      invalidateUsageQueries();
    },
  });
  const remove = trpc.providerRouter.deleteProvider.useMutation({
    onSuccess: () => {
      void utils.providerRouter.queryProviders.invalidate();
      void utils.modelRouter.queryModels.invalidate();
      void utils.agentRouter.queryAgents.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
      invalidateUsageQueries();
    },
  });
  const testProvider = trpc.providerRouter.testProvider.useMutation();

  const [draft, setDraft] = useState<ProviderDraft>(emptyDraft());
  const [formOpen, setFormOpen] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ProviderStatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<ProviderTypeFilter>('all');
  const [showAll, setShowAll] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<ProviderDraft | null>(null);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const [pendingProviderDelete, setPendingProviderDelete] = useState<{ id: string; name: string } | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({});

  const formCardRef = useRef<HTMLElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const prevSignalRef = useRef(focusNewProviderSignal);

  useEffect(() => {
    if (focusNewProviderSignal !== prevSignalRef.current) {
      prevSignalRef.current = focusNewProviderSignal;
      setFormOpen(true);
      window.setTimeout(() => {
        formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        nameInputRef.current?.focus();
      }, 40);
    }
  }, [focusNewProviderSignal]);

  const providerList = providers.data ?? [];
  const catalogProviders = useMemo(
    () => providerList.filter((provider) => provider.name !== ProviderName.LILKA_FREE && provider.name !== 'custom-models'),
    [providerList],
  );

  const kpis = useMemo(() => computeProviderKpis(catalogProviders), [catalogProviders]);
  const sortedProviders = useMemo(() => sortProvidersForDisplay(catalogProviders, providerDisplayName), [catalogProviders]);
  const filteredProviders = useMemo(
    () =>
      filterProviders(sortedProviders, {
        search,
        status: statusFilter,
        type: typeFilter,
        displayName: providerDisplayName,
      }),
    [sortedProviders, search, statusFilter, typeFilter],
  );

  const hasActiveFilters = Boolean(search.trim()) || statusFilter !== 'all' || typeFilter !== 'all';
  const visibleProviders = hasActiveFilters || showAll ? filteredProviders : filteredProviders.slice(0, DEFAULT_VISIBLE_PROVIDERS);
  const canPaginate = !hasActiveFilters && filteredProviders.length > DEFAULT_VISIBLE_PROVIDERS;

  const saveNew = async () => {
    const authFields = normalizeAuthFields(draft.authFields);
    try {
      await create.mutateAsync({
        name: draft.name.trim(),
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim() ? draft.apiKey : undefined,
        authFields: (authFields.length ? authFields : undefined) as Parameters<typeof create.mutateAsync>[0]['authFields'],
        billingMode: draft.billingMode,
        credentials: draft.credentials.map(({ id, name, apiKey }) => ({
          id,
          name,
          apiKey: apiKey || undefined,
        })),
      });
      setDraft(emptyDraft());
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  const saveEdit = async (id: string) => {
    if (!editingDraft) return;
    try {
      await update.mutateAsync({
        id,
        name: editingDraft.name.trim(),
        baseUrl: editingDraft.baseUrl.trim(),
        apiKey: editingDraft.apiKey.trim() ? editingDraft.apiKey : undefined,
        authFields: normalizeEditedAuthFields(editingDraft.authFields) as Parameters<typeof update.mutateAsync>[0]['authFields'],
        billingMode: editingDraft.billingMode,
        credentials: editingDraft.credentials.map(({ id, name, apiKey }) => ({
          id,
          name,
          apiKey: apiKey || undefined,
        })),
      });
      setEditingId(null);
      setEditingDraft(null);
    } catch {
      // Mutation state renders the recovery message below.
    }
  };

  const startEdit = (provider: NonNullable<typeof providers.data>[number]) => {
    setEditingId(provider.id);
    setEditingDraft({
      name: provider.name,
      baseUrl: provider.baseUrl,
      apiKey: '',
      credentials: (provider.credentials ?? []).map((credential) => ({
        ...credential,
        apiKey: '',
      })),
      authFields:
        provider.authFields?.map((field) => ({
          id: createAuthFieldDraft().id,
          target: field.target,
          name: field.name,
          value: '',
          prefix: field.prefix ?? '',
          configured: field.configured,
          preserveValueFrom: field.configured ? { target: field.target, name: field.name } : undefined,
        })) ?? [],
      billingMode: provider.billingMode,
    });
  };

  const handleTestProvider = async (providerId: string, credentialId?: string) => {
    setTestingProviderId(providerId);
    try {
      const result = await testProvider.mutateAsync(credentialId ? { id: providerId, credentialId } : providerId);
      if (result.ok && credentialId) await utils.modelRouter.queryModels.invalidate();
      setTestResults((current) => ({
        ...current,
        [providerId]: { ...result, credentialId },
      }));
    } catch (error) {
      setTestResults((current) => ({
        ...current,
        [providerId]: {
          credentialId,
          ok: false,
          error: error instanceof Error ? error.message : uiText('console.provider.test.failed.1cf592'),
        },
      }));
    } finally {
      setTestingProviderId(null);
    }
  };

  const handleRefresh = () => {
    if ('refetch' in providers && typeof providers.refetch === 'function') {
      void providers.refetch();
    } else {
      void utils.providerRouter?.queryProviders?.invalidate?.();
    }
  };

  const canCreate = Boolean(draft.name.trim() && draft.baseUrl.trim() && !create.isPending);
  const editingProvider = editingId ? providerList.find((p) => p.id === editingId) : null;

  return (
    <div className={frame.page}>
      <ConfirmDialog
        isOpen={Boolean(pendingProviderDelete)}
        title={uiText('console.delete.custom.provider.b221d1')}
        message={pendingProviderDelete ? uiText('console.delete.models.or.settings.still.in.use.prevent.7c9617', { value0: pendingProviderDelete.name }) : ''}
        confirmLabel={uiText('console.delete.provider.9ad5d5')}
        cancelLabel={uiText('components.cancel.c111e0')}
        variant="danger"
        isPending={remove.isPending}
        errorMessage={remove.error?.message ?? null}
        onConfirm={() =>
          pendingProviderDelete &&
          remove.mutate(pendingProviderDelete.id, {
            onSuccess: () => setPendingProviderDelete(null),
          })
        }
        onCancel={() => {
          if (!remove.isPending) setPendingProviderDelete(null);
        }}
      />

      <section className={frame.kpiGrid4} aria-label={uiText('providers.kpi.total')}>
        <div className={frame.kpiCard}>
          <div className={frame.kpiLabelRow}>
            <span className={frame.kpiLabel}>{uiText('providers.kpi.total')}</span>
          </div>
          <span className={frame.kpiValue}>{kpis.total}</span>
        </div>
        <div className={frame.kpiCard}>
          <div className={frame.kpiLabelRow}>
            <span className={frame.kpiDotOk} aria-hidden="true" />
            <span className={frame.kpiLabel}>{uiText('providers.kpi.configured')}</span>
          </div>
          <span className={frame.kpiValue}>{kpis.configured}</span>
        </div>
        <div className={frame.kpiCard}>
          <div className={frame.kpiLabelRow}>
            <span className={frame.kpiLabel}>{uiText('providers.kpi.custom')}</span>
          </div>
          <span className={frame.kpiValue}>{kpis.custom}</span>
        </div>
        <div className={frame.kpiCard}>
          <div className={frame.kpiLabelRow}>
            <span className={frame.kpiDotLocal} aria-hidden="true" />
            <span className={frame.kpiLabel}>{uiText('providers.kpi.local')}</span>
          </div>
          <span className={frame.kpiValue}>{kpis.local}</span>
        </div>
      </section>

      <Stack gap={10}>
        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Icon name="Search" size="sm" className={styles.searchIcon} />
            <input
              type="search"
              className={styles.searchInput}
              aria-label={uiText('console.search.providers.55fb7c')}
              placeholder={uiText('console.search.providers.55fb7c')}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div className={styles.toolbarControls}>
            <select
              className={`lk-select ${styles.filterSelect}`}
              aria-label={uiText('providers.filter.statusAria')}
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as ProviderStatusFilter)}
            >
              <option value="all">{uiText('providers.filter.statusAll')}</option>
              <option value="configured">{uiText('providers.filter.statusConfigured')}</option>
              <option value="local">{uiText('providers.filter.statusLocal')}</option>
              <option value="needs-setup">{uiText('providers.filter.statusNeedsSetup')}</option>
            </select>
            <select
              className={`lk-select ${styles.filterSelect}`}
              aria-label={uiText('providers.filter.typeAria')}
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value as ProviderTypeFilter)}
            >
              <option value="all">{uiText('providers.filter.typeAll')}</option>
              <option value="built-in">{uiText('providers.filter.typeBuiltIn')}</option>
              <option value="custom">{uiText('providers.filter.typeCustom')}</option>
            </select>
            {hasActiveFilters ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                  setTypeFilter('all');
                }}
              >
                {uiText('providers.filter.clear')}
              </Button>
            ) : null}
            <Button variant="default" size="sm" leftIcon={<Icon name="Refresh" size="sm" />} onClick={handleRefresh}>
              {uiText('providers.action.refreshStatus')}
            </Button>
          </div>
        </div>

        {providers.isError ? (
          <EmptyState
            icon="Flag"
            title={uiText('console.could.not.load.providers.42ef2e')}
            description={providers.error?.message ?? uiText('console.refresh.the.console.before.creating.editing.or.removing.providers.0d8df4')}
            tone="error"
            density="inline"
            role="alert"
          />
        ) : null}
        {update.isPending ? <InlineStatus compact>{uiText('console.saving.provider.changes.67aa1e')}</InlineStatus> : null}
        {update.isError ? <InlineStatus tone="error">{update.error?.message ?? uiText('console.could.not.save.the.provider.3779ec')}</InlineStatus> : null}
        {remove.isPending ? <InlineStatus compact>{uiText('components.removing.custom.provider.439180')}</InlineStatus> : null}
        {remove.isError ? <InlineStatus tone="error">{remove.error?.message ?? uiText('console.could.not.remove.the.provider.645f9c')}</InlineStatus> : null}

        {!providers.isError ? (
          <section className={styles.listCard} aria-label={uiText('components.configured.providers.51f717')}>
            {providers.isLoading ? (
              <div className={styles.loadingState}>{uiText('components.loading.9e0a40')}</div>
            ) : filteredProviders.length === 0 ? (
              <div className={styles.emptyWrap}>
                <EmptyState
                  icon="Grid"
                  title={hasActiveFilters ? uiText('providers.list.emptyFiltered') : uiText('console.no.configured.providers.adfe54')}
                  description={
                    hasActiveFilters ? uiText('providers.list.emptyFilteredDesc') : uiText('console.wait.for.built.in.providers.to.appear.when.the.ede987')
                  }
                  density="inline"
                />
              </div>
            ) : (
              <div className={styles.listRows}>
                {visibleProviders.map((provider) => (
                  <ProviderRow
                    key={provider.id}
                    provider={provider}
                    isTesting={testingProviderId === provider.id}
                    testResult={testResults[provider.id]}
                    removePending={remove.isPending}
                    onTest={(credentialId) => void handleTestProvider(provider.id, credentialId)}
                    onEdit={() => startEdit(provider)}
                    onRemove={() => setPendingProviderDelete({ id: provider.id, name: provider.name })}
                  />
                ))}
              </div>
            )}
            {canPaginate ? (
              <div className={styles.listFooter}>
                <button type="button" className={styles.showAllBtn} onClick={() => setShowAll((current) => !current)}>
                  {showAll ? uiText('providers.list.showFewer') : uiText('providers.list.showAll', { count: filteredProviders.length })}
                </button>
              </div>
            ) : null}
          </section>
        ) : null}
      </Stack>

      {editingProvider && editingDraft ? (
        <ProviderEditDialog
          open
          title={uiText('console.edit.provider.4a699f', { value0: editingProvider.name })}
          draft={editingDraft}
          nameReadOnly={isSystemProvider(editingProvider.name)}
          isPending={update.isPending}
          onChange={setEditingDraft}
          onClose={() => {
            if (update.isPending) return;
            setEditingId(null);
            setEditingDraft(null);
          }}
          onSave={() => void saveEdit(editingProvider.id)}
        />
      ) : null}

      {formOpen ? (
        <section ref={formCardRef} className={frame.sectionCard} aria-label={uiText('console.new.custom.provider.a1de2c')}>
          <div className={frame.sectionHeader}>
            <div className={frame.sectionTitleGroup}>
              <h2 className={frame.sectionTitle}>{uiText('console.new.custom.provider.a1de2c')}</h2>
              <p className={frame.sectionSubtitle}>{uiText('providers.form.subtitle')}</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="X" size="sm" />}
              onClick={() => {
                setDraft(emptyDraft());
                setFormOpen(false);
              }}
            >
              {uiText('components.cancel.c111e0')}
            </Button>
          </div>
          <div className={styles.formCardBody}>
            <ProviderForm draft={draft} onChange={setDraft} nameInputRef={nameInputRef} />
            {create.isPending ? <InlineStatus compact>{uiText('components.creating.provider.and.updating.the.list.2b2f58')}</InlineStatus> : null}
            {create.isError ? (
              <InlineStatus tone="error">{create.error?.message ?? uiText('console.could.not.create.the.provider.4aa221')}</InlineStatus>
            ) : null}
          </div>
          <div className={styles.formFooter}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(emptyDraft());
                setFormOpen(false);
              }}
            >
              {uiText('components.cancel.c111e0')}
            </Button>
            <Button variant="primary" size="sm" disabled={!canCreate} onClick={() => void saveNew()} leftIcon={<Icon name="Plus" size="sm" />}>
              {create.isPending ? uiText('components.creating.provider.da1354') : uiText('console.create.provider.e35f4b')}
            </Button>
          </div>
        </section>
      ) : (
        <div className={styles.collapsedFormBar}>
          <Button
            variant="default"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => {
              setFormOpen(true);
              window.setTimeout(() => nameInputRef.current?.focus(), 30);
            }}
          >
            {uiText('providers.header.newCustomProvider')}
          </Button>
        </div>
      )}
    </div>
  );
}

function ProviderEditDialog({
  open,
  title,
  draft,
  nameReadOnly,
  isPending,
  onChange,
  onClose,
  onSave,
}: {
  open: boolean;
  title: string;
  draft: ProviderDraft;
  nameReadOnly: boolean;
  isPending: boolean;
  onChange: (draft: ProviderDraft) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      pending={isPending}
      width={720}
      title={
        <span className={styles.dialogTitle}>
          <Icon name="Tool" size="sm" className={styles.dialogTitleIcon} aria-hidden />
          {title}
        </span>
      }
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={isPending} onClick={onClose}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" disabled={isPending} onClick={onSave}>
            {isPending ? uiText('components.saving.provider.fadcac') : uiText('console.save.provider.62a2de')}
          </Button>
        </>
      }
    >
      <ProviderForm draft={draft} onChange={onChange} nameReadOnly={nameReadOnly} />
    </Dialog>
  );
}

function ProviderForm({
  draft,
  onChange,
  nameReadOnly = false,
  nameInputRef,
}: {
  draft: ProviderDraft;
  onChange: (draft: ProviderDraft) => void;
  nameReadOnly?: boolean;
  nameInputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const idPrefix = useId();
  const [authFieldsExpanded, setAuthFieldsExpanded] = useState(true);
  const [showDefaultKey, setShowDefaultKey] = useState(false);
  const [revealedAuthFieldIds, setRevealedAuthFieldIds] = useState<Set<string>>(() => new Set());

  const setField = (field: keyof ProviderDraft, value: ProviderDraft[keyof ProviderDraft]) => onChange({ ...draft, [field]: value });
  const updateAuthField = (index: number, patch: Partial<AuthFieldDraft>) => {
    const next = draft.authFields.map((field, current) => (current === index ? { ...field, ...patch } : field));
    setField('authFields', next);
  };

  const toggleRevealAuthField = (id: string) => {
    setRevealedAuthFieldIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const nameId = `${idPrefix}-name`;
  const urlId = `${idPrefix}-url`;
  const billingId = `${idPrefix}-billing`;
  const apiKeyId = `${idPrefix}-apikey`;

  return (
    <div className={styles.formShell}>
      <div className={styles.formRow3}>
        <Field
          htmlFor={nameId}
          label={uiText('console.provider.name.c734ce')}
          hint={nameReadOnly ? uiText('console.the.name.identifies.this.system.integration.and.cannot.be.ad8148') : undefined}
        >
          <input
            ref={nameInputRef}
            id={nameId}
            className={`${INPUT_CLASS} ${styles.controlFull}`}
            aria-label={uiText('console.provider.name.c734ce')}
            placeholder={uiText('components.my.api.17d6db')}
            readOnly={nameReadOnly}
            aria-required="true"
            value={draft.name}
            onChange={(e) => setField('name', e.target.value)}
          />
        </Field>
        <Field htmlFor={urlId} label="Base URL">
          <input
            id={urlId}
            className={`${INPUT_CLASS} ${styles.controlFull}`}
            aria-label={uiText('components.provider.base.url.00da8b')}
            placeholder="https://host/v1"
            value={draft.baseUrl}
            onChange={(e) => setField('baseUrl', e.target.value)}
          />
        </Field>
        <Field htmlFor={billingId} label={uiText('console.token.based.billing.052836')}>
          <select
            id={billingId}
            className={`lk-select ${styles.formSelect}`}
            aria-label={uiText('console.token.based.billing.052836')}
            value={draft.billingMode}
            onChange={(e) => setField('billingMode', e.target.value as ProviderDraft['billingMode'])}
          >
            <option value="unknown">{uiText('components.unknown.385c6f')}</option>
            <option value="local">{uiText('console.local.no.billing.7739d4')}</option>
            <option value="free">{uiText('usage.billing.free')}</option>
            <option value="subscription">{uiText('usage.billing.subscription')}</option>
            <option value="enterprise">{uiText('usage.billing.enterprise')}</option>
            <option value="metered">{uiText('components.metered.3e51ea')}</option>
          </select>
        </Field>
      </div>

      <div className={styles.formRow2}>
        <Field
          htmlFor={apiKeyId}
          label={uiText('console.default.api.key.438fd6')}
          hint={uiText('components.optional.use.when.the.provider.accepts.authorization.bearer.c91e95')}
        >
          <div className={styles.secretInputWrap}>
            <input
              id={apiKeyId}
              className={`${INPUT_CLASS} ${styles.controlFull} ${styles.secretInput}`}
              type={showDefaultKey ? 'text' : 'password'}
              placeholder={uiText('components.paste.the.key.or.leave.blank.ec436a')}
              value={draft.apiKey}
              onChange={(e) => setField('apiKey', e.target.value)}
            />
            <button
              type="button"
              className={styles.eyeBtn}
              aria-label={showDefaultKey ? uiText('providers.form.hideSecret') : uiText('providers.form.showSecret')}
              aria-pressed={showDefaultKey}
              onClick={() => setShowDefaultKey((v) => !v)}
            >
              <Icon name={showDefaultKey ? 'EyeOff' : 'Eye'} size="sm" />
            </button>
          </div>
        </Field>

        <fieldset className={styles.additionalKeysCard}>
          <legend className={styles.srOnly}>{uiText('settings.providers.additionalKeys.title')}</legend>
          <div className={styles.additionalKeysHeader}>
            <div className={styles.additionalKeysTitleWrap}>
              <span className={styles.fieldLabel}>{uiText('settings.providers.additionalKeys.title')}</span>
              <span className={styles.fieldHint}>{uiText('settings.providers.additionalKeys.help')}</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<Icon name="Plus" size="sm" />}
              onClick={() => setField('credentials', [...draft.credentials, { id: crypto.randomUUID(), name: '', apiKey: '' }])}
            >
              {uiText('settings.providers.additionalKeys.add')}
            </Button>
          </div>
          {draft.credentials.map((credential) => (
            <div key={credential.id} className={styles.credentialRow}>
              <input
                className={`${INPUT_CLASS} ${styles.controlFull}`}
                aria-label={uiText('settings.providers.additionalKeys.nameLabel')}
                placeholder={uiText('settings.providers.additionalKeys.namePlaceholder')}
                value={credential.name}
                onChange={(event) =>
                  setField(
                    'credentials',
                    draft.credentials.map((item) => (item.id === credential.id ? { ...item, name: event.target.value } : item)),
                  )
                }
              />
              <input
                className={`${INPUT_CLASS} ${styles.controlFull}`}
                type="password"
                autoComplete="new-password"
                aria-label={uiText('settings.providers.additionalKeys.apiKeyLabel')}
                placeholder={credential.configured ? 'Configurada; deixe vazio para manter' : 'Chave de API'}
                value={credential.apiKey}
                onChange={(event) =>
                  setField(
                    'credentials',
                    draft.credentials.map((item) => (item.id === credential.id ? { ...item, apiKey: event.target.value } : item)),
                  )
                }
              />
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={uiText('settings.providers.additionalKeys.remove')}
                onClick={() =>
                  setField(
                    'credentials',
                    draft.credentials.filter((item) => item.id !== credential.id),
                  )
                }
              >
                <Icon name="X" size="sm" />
              </Button>
            </div>
          ))}
        </fieldset>
      </div>

      <section className={styles.authFieldsSection}>
        <div className={styles.authFieldsHeader}>
          <button
            type="button"
            className={styles.authFieldsToggle}
            aria-expanded={authFieldsExpanded}
            aria-label={uiText('providers.form.authFieldsToggleAria')}
            onClick={() => setAuthFieldsExpanded((expanded) => !expanded)}
          >
            <Icon name="ChevR" size="sm" className={`${styles.chevron} ${authFieldsExpanded ? styles.chevronOpen : ''}`} />
            <span className={styles.fieldGroupTitle}>{uiText('console.authentication.fields.5f143d')}</span>
            <span className={styles.authFieldsCount}>{draft.authFields.length}</span>
          </button>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => {
              setAuthFieldsExpanded(true);
              setField('authFields', [...draft.authFields, createAuthFieldDraft()]);
            }}
          >
            {uiText('console.add.field.756c84')}
          </Button>
        </div>

        {authFieldsExpanded ? (
          <div className={styles.authFieldsBody}>
            {draft.authFields.some((field) => field.configured) ? (
              <InlineStatus compact>{uiText('console.configured.fields.are.preserved.when.their.secret.value.is.710765')}</InlineStatus>
            ) : null}
            {draft.authFields.map((field, index) => {
              const revealed = revealedAuthFieldIds.has(field.id);
              const targetId = `${idPrefix}-af-target-${field.id}`;
              const fnameId = `${idPrefix}-af-name-${field.id}`;
              const prefixId = `${idPrefix}-af-prefix-${field.id}`;
              const valueId = `${idPrefix}-af-value-${field.id}`;
              return (
                <div key={field.id} className={styles.authFieldRow}>
                  <Field htmlFor={targetId} label={uiText('components.destination.bd2fd9')}>
                    <select
                      id={targetId}
                      className={`lk-select ${styles.formSelect}`}
                      aria-label={uiText('console.authentication.field.target.72498d')}
                      value={field.target}
                      onChange={(e) => updateAuthField(index, { target: e.target.value as AuthFieldTarget })}
                    >
                      <option value="header">Header</option>
                      <option value="query">Query</option>
                      <option value="body">Body</option>
                    </select>
                  </Field>
                  <Field htmlFor={fnameId} label={uiText('console.field.name.7a6dd3')}>
                    <input
                      id={fnameId}
                      className={`${INPUT_CLASS} ${styles.controlFull}`}
                      aria-label={uiText('console.authentication.field.name.dc0ce4')}
                      placeholder="Authorization"
                      value={field.name}
                      onChange={(e) => updateAuthField(index, { name: e.target.value })}
                    />
                  </Field>
                  <Field htmlFor={prefixId} label={uiText('components.prefix.5be254')}>
                    <input
                      id={prefixId}
                      className={`${INPUT_CLASS} ${styles.controlFull}`}
                      aria-label={uiText('console.authentication.field.prefix.c8b048')}
                      placeholder="Bearer "
                      value={field.prefix}
                      onChange={(e) => updateAuthField(index, { prefix: e.target.value })}
                    />
                  </Field>
                  <Field htmlFor={valueId} label={uiText('components.secret.value.d37ff1')}>
                    <div className={styles.secretInputWrap}>
                      <input
                        id={valueId}
                        className={`${INPUT_CLASS} ${styles.controlFull} ${styles.secretInput}`}
                        type={revealed ? 'text' : 'password'}
                        aria-label={uiText('console.authentication.field.secret.value.4877f8')}
                        placeholder={
                          field.configured
                            ? uiText('components.leave.blank.to.preserve.the.saved.value.8b04ce')
                            : uiText('components.paste.the.secret.value.9a117b')
                        }
                        value={field.value}
                        onChange={(e) => updateAuthField(index, { value: e.target.value })}
                      />
                      <button
                        type="button"
                        className={styles.eyeBtn}
                        aria-label={revealed ? uiText('providers.form.hideSecret') : uiText('providers.form.showSecret')}
                        aria-pressed={revealed}
                        onClick={() => toggleRevealAuthField(field.id)}
                      >
                        <Icon name={revealed ? 'EyeOff' : 'Eye'} size="sm" />
                      </button>
                    </div>
                  </Field>
                  <div className={styles.authFieldRemove}>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconOnly
                      aria-label={uiText('console.remove.authentication.field.b012f9')}
                      onClick={() =>
                        setField(
                          'authFields',
                          draft.authFields.filter((_, current) => current !== index),
                        )
                      }
                    >
                      <Icon name="X" size="sm" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </section>
    </div>
  );
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: string; children: ReactNode }) {
  return (
    <div className={styles.fieldRoot}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={styles.fieldLabel}>
          {label}
        </label>
      ) : (
        <Text as="span" size={11} weight={600} tone="secondary">
          {label}
        </Text>
      )}
      {children}
      {hint ? (
        <Text as="span" tone="muted" leading={1.35} className={styles.fieldHint}>
          {hint}
        </Text>
      ) : null}
    </div>
  );
}
