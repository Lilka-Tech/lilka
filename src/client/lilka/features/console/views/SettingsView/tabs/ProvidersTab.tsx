import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { INPUT_CLASS, inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { ConsoleCatalogGrid, type ConsoleCatalogGridItem } from '@/client/lilka/features/console/components/ConsoleCatalogGrid';
import { consoleCatalogCardDescStyle, consoleCatalogCardTitleStyle } from '@/client/lilka/features/console/consoleViewLayout';
import { providerDisplayName as sharedProviderDisplayName } from '@/client/lilka/features/console/modelPresentation';
import { LilkaFreeSetupDialog } from '@/client/lilka/features/console/views/AiView/LilkaFreeWizard';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';
import { providerDiagnosticCopy } from './provider-diagnostic-copy';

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
  credentials: Array<{ id: string; name: string; apiKey: string; configured?: boolean }>;
  authFields: AuthFieldDraft[];
  billingMode: ProviderBillingMode;
};

const SYSTEM_PROVIDER_NAMES = new Set<string>(Object.values(ProviderName));

function providerDisplayName(name: string): string {
  if (name === ProviderName.TYPESAFE) return 'TypeSafe (Jev System One)';
  if (name === ProviderName.LILKA_FREE) return 'Lilka Free';
  return sharedProviderDisplayName(name);
}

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

const createAuthFieldDraft = (field?: Partial<AuthFieldDraft>): AuthFieldDraft => ({
  id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
  target: field?.target ?? 'header',
  name: field?.name ?? '',
  value: field?.value ?? '',
  prefix: field?.prefix ?? '',
  configured: field?.configured ?? false,
});

const isSystemProvider = (name: string) => SYSTEM_PROVIDER_NAMES.has(name.toLowerCase());

const LOCAL_PROVIDER_NAMES = new Set(['ollama', 'lmstudio', 'llamacpp', 'vllm', 'laya-local']);

const isLocalProvider = (name: string) => LOCAL_PROVIDER_NAMES.has(name.toLowerCase());

const providerHasAuth = (provider: {
  hasApiKey?: boolean;
  credentials?: Array<{ configured?: boolean }>;
  authFields?: Array<{ configured?: boolean }> | null;
}) =>
  Boolean(provider.hasApiKey || provider.credentials?.some((credential) => credential.configured) || provider.authFields?.some((field) => field.configured));

const canTestProvider = (provider: {
  name: string;
  hasApiKey?: boolean;
  credentials?: Array<{ configured?: boolean }>;
  authFields?: Array<{ configured?: boolean }> | null;
}) => providerHasAuth(provider) || isLocalProvider(provider.name);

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

const lilkaFreeFeaturedCardStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 16,
  padding: '20px 22px',
  borderRadius: 12,
  border: '1px solid color-mix(in oklab, var(--lk-accent) 42%, var(--lk-border))',
  background:
    'linear-gradient(135deg, color-mix(in oklab, var(--lk-accent) 14%, var(--lk-panel)) 0%, var(--lk-panel) 55%, color-mix(in oklab, var(--lk-accent) 6%, var(--lk-bg-2)) 100%)',
  boxShadow: 'var(--lk-sh-1)',
};

function LilkaFreeFeaturedProviderCard({ onOpenSetup }: { onOpenSetup: () => void }) {
  const setup = trpc.freeSetupRouter.describeFreeSetup.useQuery();
  const configured = Boolean(
    setup.data?.apiKeys.some((step) => step.configured) || setup.data?.oauth.some((step) => step.connected) || setup.data?.acps.some((step) => step.healthy),
  );
  return (
    <article style={lilkaFreeFeaturedCardStyle} aria-label={providerDisplayName(ProviderName.LILKA_FREE)}>
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 14,
          flex: '1 1 280px',
          minWidth: 0,
        }}
      >
        <span
          style={{
            flexShrink: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 40,
            height: 40,
            borderRadius: 10,
            background: 'color-mix(in oklab, var(--lk-accent) 18%, var(--lk-bg-2))',
            border: '1px solid color-mix(in oklab, var(--lk-accent) 35%, var(--lk-border))',
            color: 'var(--lk-accent)',
          }}
        >
          <Icon name="Model" size="md" />
        </span>
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <h3
              style={{
                ...consoleCatalogCardTitleStyle,
                fontSize: 16,
                whiteSpace: 'normal',
              }}
            >
              {providerDisplayName(ProviderName.LILKA_FREE)}
            </h3>
            <Chip tone="ok">{uiText('lilkaFree.free')}</Chip>
            <Chip tone="default">{uiText('components.system.2bd603')}</Chip>
          </div>
          <p
            style={{
              ...consoleCatalogCardDescStyle,
              margin: 0,
              fontSize: 12.5,
              lineHeight: 1.5,
              maxWidth: 'min(720px, 100%)',
            }}
          >
            {uiText('lilkaFree.providerDescription')}
          </p>
          <p
            style={{
              margin: 0,
              fontSize: 11.5,
              color: 'var(--lk-fg-3)',
              lineHeight: 1.45,
              maxWidth: 'min(720px, 100%)',
            }}
          >
            {uiText('lilkaFree.guidedIntro')}
          </p>
        </div>
      </div>
      <div
        style={{
          display: 'flex',
          flexShrink: 0,
          alignItems: 'center',
          justifyContent: 'flex-end',
          marginLeft: 'auto',
        }}
      >
        <Button variant="primary" size="md" leftIcon={<Icon name="Settings" size="sm" />} onClick={onOpenSetup}>
          {uiText(configured ? 'qa.free.manage' : 'lilkaFree.setup')}
        </Button>
      </div>
    </article>
  );
}

function providerGridItem(
  provider: ProviderListItem,
  state: {
    isTesting: boolean;
    testResult?: ProviderTestResult;
    removePending: boolean;
  },
  actions: {
    test: (credentialId?: string) => void;
    edit: () => void;
    remove: () => void;
  },
): ConsoleCatalogGridItem {
  const hasAuth = providerHasAuth(provider);
  const systemProvider = isSystemProvider(provider.name);
  return {
    id: provider.id,
    name: providerDisplayName(provider.name),
    description: provider.name === ProviderName.TYPESAFE ? 'https://api.typesafe.ai/v1/systemone · decision engine (Jev)' : provider.baseUrl,
    icon: 'Tool',
    badges: <ProviderBadges provider={provider} hasAuth={hasAuth} systemProvider={systemProvider} />,
    footer: (
      <ProviderCardActions
        provider={provider}
        hasAuth={hasAuth}
        systemProvider={systemProvider}
        showTest={canTestProvider(provider)}
        state={state}
        actions={actions}
      />
    ),
  };
}

function ProviderBadges({ provider, hasAuth, systemProvider }: { provider: ProviderListItem; hasAuth: boolean; systemProvider: boolean }) {
  const billingTone = provider.billingMode === 'local' ? 'ok' : provider.billingMode === 'metered' ? 'default' : 'info';
  const billingLabel =
    provider.billingMode === 'local'
      ? 'local'
      : provider.billingMode === 'metered'
        ? uiText('components.metered.b0e9c2')
        : uiText('console.unknown.cost.353cd6');
  return (
    <>
      <Chip tone={systemProvider ? 'default' : 'ok'}>{systemProvider ? uiText('components.system.2bd603') : 'custom'}</Chip>
      {!hasAuth && provider.billingMode !== 'local' ? <Chip>{uiText('qa.provider.template')}</Chip> : null}
      {hasAuth ? <Chip tone="ok">{uiText('components.authentication.configured.48df4a')}</Chip> : null}
      <Chip tone={billingTone}>{billingLabel}</Chip>
    </>
  );
}

function ProviderCardActions({
  provider,
  hasAuth,
  systemProvider,
  showTest,
  state,
  actions,
}: {
  provider: ProviderListItem;
  hasAuth: boolean;
  systemProvider: boolean;
  showTest: boolean;
  state: {
    isTesting: boolean;
    testResult?: ProviderTestResult;
    removePending: boolean;
  };
  actions: { test: (credentialId?: string) => void; edit: () => void; remove: () => void };
}) {
  const [credentialId, setCredentialId] = useState('');
  const hasPrimary = Boolean(provider.hasApiKey || provider.authFields?.some((field) => field.configured) || isLocalProvider(provider.name));
  const selectedAvailable = !credentialId
    ? hasPrimary
    : Boolean(provider.credentials?.some((credential) => credential.id === credentialId && credential.configured));
  return (
    <div
      style={{
        display: 'flex',
        gap: 6,
        flexWrap: 'wrap',
        justifyContent: 'flex-end',
      }}
    >
      <ProviderTestStatus result={state.testResult?.credentialId === (credentialId || undefined) ? state.testResult : undefined} />
      {provider.credentials?.length ? (
        <select
          aria-label={`Chave para testar ${providerDisplayName(provider.name)}`}
          value={credentialId}
          disabled={state.isTesting}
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
        <Button variant="default" size="sm" disabled={state.isTesting || !selectedAvailable} onClick={() => actions.test(credentialId || undefined)}>
          {state.isTesting ? uiText('components.testing.982c61') : credentialId ? 'Testar e sincronizar' : uiText('components.test.25b9d5')}
        </Button>
      ) : null}
      <Button variant={hasAuth ? 'ghost' : 'default'} size="sm" onClick={actions.edit}>
        {hasAuth ? uiText('chat.edit.2b5f23') : uiText('console.add.api.key.5f9528')}
      </Button>
      <ProviderDeleteButton providerName={provider.name} hidden={systemProvider} pending={state.removePending} onRemove={actions.remove} />
    </div>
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

function ProviderDeleteButton({ providerName, hidden, pending, onRemove }: { providerName: string; hidden: boolean; pending: boolean; onRemove: () => void }) {
  if (hidden) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      iconOnly
      aria-label={uiText('console.delete.provider.e43ea5', {
        value0: providerName,
      })}
      disabled={pending}
      onClick={onRemove}
    >
      <Icon name="Trash" size="sm" />
    </Button>
  );
}

export function ProvidersTab() {
  const utils = trpc.useUtils();
  const providers = trpc.providerRouter.queryProviders.useQuery();
  const create = trpc.providerRouter.createProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });
  const update = trpc.providerRouter.updateProvider.useMutation({
    onSuccess: () => utils.providerRouter.queryProviders.invalidate(),
  });
  const remove = trpc.providerRouter.deleteProvider.useMutation({
    onSuccess: () => {
      void utils.providerRouter.queryProviders.invalidate();
      void utils.modelRouter.queryModels.invalidate();
      void utils.agentRouter.queryAgents.invalidate();
      void utils.userSettingsRouter.queryUserSettings.invalidate();
    },
  });
  const testProvider = trpc.providerRouter.testProvider.useMutation();

  const [draft, setDraft] = useState<ProviderDraft>(emptyDraft());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<ProviderDraft | null>(null);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const [pendingProviderDelete, setPendingProviderDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({});
  const [freeWizardOpen, setFreeWizardOpen] = useState(false);

  const saveNew = async () => {
    const authFields = normalizeAuthFields(draft.authFields);
    try {
      await create.mutateAsync({
        name: draft.name.trim(),
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim() ? draft.apiKey : undefined,
        authFields: (authFields.length ? authFields : undefined) as Parameters<typeof create.mutateAsync>[0]['authFields'],
        billingMode: draft.billingMode,
        credentials: draft.credentials.map(({ id, name, apiKey }) => ({ id, name, apiKey: apiKey || undefined })),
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
        credentials: editingDraft.credentials.map(({ id, name, apiKey }) => ({ id, name, apiKey: apiKey || undefined })),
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
      credentials: (provider.credentials ?? []).map((credential) => ({ ...credential, apiKey: '' })),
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

  const canCreate = draft.name.trim() && draft.baseUrl.trim() && !create.isPending;
  const providerList = providers.data ?? [];
  const lilkaFreeProvider = providerList.find((provider) => provider.name === ProviderName.LILKA_FREE);
  const catalogProviders = providerList.filter((provider) => provider.name !== ProviderName.LILKA_FREE && provider.name !== 'custom-models');

  const handleTestProvider = async (providerId: string, credentialId?: string) => {
    setTestingProviderId(providerId);
    try {
      const result = await testProvider.mutateAsync(credentialId ? { id: providerId, credentialId } : providerId);
      if (result.ok && credentialId) await utils.modelRouter.queryModels.invalidate();
      setTestResults((current) => ({ ...current, [providerId]: { ...result, credentialId } }));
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

  const providerGridItems = catalogProviders.map((provider) =>
    providerGridItem(
      provider,
      {
        isTesting: testingProviderId === provider.id,
        testResult: testResults[provider.id],
        removePending: remove.isPending,
      },
      {
        test: (credentialId) => void handleTestProvider(provider.id, credentialId),
        edit: () => startEdit(provider),
        remove: () => setPendingProviderDelete({ id: provider.id, name: provider.name }),
      },
    ),
  );

  const editingProvider = editingId ? providerList.find((p) => p.id === editingId) : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <LilkaFreeSetupDialog open={freeWizardOpen} onClose={() => setFreeWizardOpen(false)} />
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Providers</div>
        <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', lineHeight: 1.45 }}>
          {uiText('console.configure.endpoints.keys.and.authentication.fields.for.built.in.c677f8')}
        </div>
      </div>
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

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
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

        {!providers.isError && !providers.isLoading && lilkaFreeProvider ? <LilkaFreeFeaturedProviderCard onOpenSetup={() => setFreeWizardOpen(true)} /> : null}

        {!providers.isError ? (
          <ConsoleCatalogGrid
            items={providerGridItems}
            isLoading={providers.isLoading}
            loadingSkeletonCount={6}
            emptyTitle={uiText('console.no.configured.providers.adfe54')}
            emptyDescription={uiText('console.wait.for.built.in.providers.to.appear.when.the.ede987')}
            searchPlaceholder={uiText('console.search.providers.55fb7c')}
            ariaLabel={uiText('components.configured.providers.51f717')}
          />
        ) : null}
      </div>

      {editingProvider && editingDraft ? (
        <ProviderEditDialog
          open
          title={uiText('console.edit.provider.4a699f', {
            value0: editingProvider.name,
          })}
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

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <ProviderForm draft={draft} onChange={setDraft} title={uiText('console.new.custom.provider.a1de2c')} />
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button variant="primary" size="sm" disabled={!canCreate} onClick={() => void saveNew()} leftIcon={<Icon name="Plus" size="sm" />}>
            {create.isPending ? uiText('components.creating.provider.da1354') : uiText('console.create.provider.e35f4b')}
          </Button>
        </div>
        {create.isPending ? <InlineStatus compact>{uiText('components.creating.provider.and.updating.the.list.2b2f58')}</InlineStatus> : null}
        {create.isError ? <InlineStatus tone="error">{create.error?.message ?? uiText('console.could.not.create.the.provider.4aa221')}</InlineStatus> : null}
      </div>
    </div>
  );
}

const providerEditOverlayStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 1200,
  display: 'grid',
  placeItems: 'center',
  overflow: 'auto',
  padding: 16,
  background: 'oklch(0.12 0.01 300 / 0.62)',
};

const providerEditDialogStyle: CSSProperties = {
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  flexDirection: 'column',
  width: 'min(640px, calc(100vw - 32px))',
  maxHeight: 'calc(100dvh - 32px)',
  overflow: 'hidden',
  border: '1px solid var(--lk-border)',
  borderRadius: 'var(--lk-r-lg)',
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg)',
  boxShadow: 'var(--lk-sh-pop)',
  outline: 'none',
};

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
  const dialogRef = useRef<HTMLElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, isPending, onClose]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => dialogRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const dialog = (
    <div style={providerEditOverlayStyle}>
      <button
        type="button"
        aria-label={uiText('components.cancel.c111e0')}
        tabIndex={-1}
        disabled={isPending}
        onClick={onClose}
        style={{
          position: 'absolute',
          inset: 0,
          cursor: 'default',
          border: 0,
          background: 'transparent',
        }}
      />
      <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={providerEditDialogStyle}>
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
          <Icon name="Tool" size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} aria-hidden />
          <h2
            id={titleId}
            style={{
              margin: 0,
              flex: 1,
              minWidth: 0,
              fontSize: 15,
              fontWeight: 650,
              lineHeight: 1.35,
            }}
          >
            {title}
          </h2>
          <Button variant="ghost" size="sm" iconOnly aria-label={uiText('components.close.7b2006')} disabled={isPending} onClick={onClose}>
            <Icon name="X" size="sm" />
          </Button>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 16 }}>
          <ProviderForm draft={draft} onChange={onChange} nameReadOnly={nameReadOnly} embedded />
        </div>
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
          <Button variant="ghost" size="sm" disabled={isPending} onClick={onClose}>
            {uiText('components.cancel.c111e0')}
          </Button>
          <Button variant="primary" size="sm" disabled={isPending} onClick={onSave}>
            {isPending ? uiText('components.saving.provider.fadcac') : uiText('console.save.provider.62a2de')}
          </Button>
        </div>
      </section>
    </div>
  );

  return createPortal(dialog, document.body);
}

function ProviderForm({
  draft,
  onChange,
  title,
  nameReadOnly = false,
  embedded = false,
}: {
  draft: ProviderDraft;
  onChange: (draft: ProviderDraft) => void;
  title?: string;
  nameReadOnly?: boolean;
  embedded?: boolean;
}) {
  const setField = (field: keyof ProviderDraft, value: ProviderDraft[keyof ProviderDraft]) => onChange({ ...draft, [field]: value });
  const updateAuthField = (index: number, patch: Partial<AuthFieldDraft>) => {
    const next = draft.authFields.map((field, current) => (current === index ? { ...field, ...patch } : field));
    setField('authFields', next);
  };

  const shellStyle: CSSProperties = embedded
    ? { display: 'flex', flexDirection: 'column', gap: 8 }
    : {
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: 10,
        border: '1px solid var(--lk-border)',
        borderRadius: 'var(--lk-r-sm)',
      };

  return (
    <div style={shellStyle}>
      {title ? <div style={{ fontSize: 12, fontWeight: 600 }}>{title}</div> : null}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
          gap: 8,
        }}
      >
        <Field
          label={uiText('console.provider.name.c734ce')}
          hint={nameReadOnly ? uiText('console.the.name.identifies.this.system.integration.and.cannot.be.ad8148') : undefined}
        >
          <input
            className={INPUT_CLASS}
            aria-label={uiText('console.provider.name.c734ce')}
            placeholder={uiText('components.my.api.17d6db')}
            readOnly={nameReadOnly}
            aria-required="true"
            value={draft.name}
            onChange={(e) => setField('name', e.target.value)}
            style={{ width: '100%', minWidth: 0 }}
          />
        </Field>
        <Field label="Base URL">
          <input
            className={INPUT_CLASS}
            aria-label={uiText('components.provider.base.url.00da8b')}
            placeholder="https://host/v1"
            value={draft.baseUrl}
            onChange={(e) => setField('baseUrl', e.target.value)}
            style={{ width: '100%', minWidth: 0 }}
          />
        </Field>
        <Field label={uiText('console.token.based.billing.052836')}>
          <select
            className="lk-select lk-control-compact"
            aria-label={uiText('console.token.based.billing.052836')}
            value={draft.billingMode}
            onChange={(e) => setField('billingMode', e.target.value as ProviderDraft['billingMode'])}
            style={{ ...inputStyle, width: '100%', minWidth: 0 }}
          >
            <option value="unknown">{uiText('components.unknown.385c6f')}</option>
            <option value="local">{uiText('console.local.no.billing.7739d4')}</option>
            <option value="metered">{uiText('components.metered.3e51ea')}</option>
          </select>
        </Field>
      </div>
      <Field label={uiText('console.default.api.key.438fd6')} hint={uiText('components.optional.use.when.the.provider.accepts.authorization.bearer.c91e95')}>
        <input
          className={INPUT_CLASS}
          type="password"
          aria-label={uiText('console.default.api.key.438fd6')}
          placeholder={uiText('components.paste.the.key.or.leave.blank.ec436a')}
          value={draft.apiKey}
          onChange={(e) => setField('apiKey', e.target.value)}
          style={{ width: '100%', minWidth: 0 }}
        />
      </Field>

      <fieldset style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12 }}>
        <legend>Chaves adicionais</legend>
        <p style={{ fontSize: 12 }}>Dê um nome para cada chave. Escolha a chave ao configurar um agente ou uma etapa de modelo personalizado.</p>
        {draft.credentials.map((credential) => (
          <div key={credential.id} style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            <input
              className={INPUT_CLASS}
              aria-label="Nome da chave"
              placeholder="Ex.: Trabalho"
              value={credential.name}
              onChange={(event) =>
                setField(
                  'credentials',
                  draft.credentials.map((item) => (item.id === credential.id ? { ...item, name: event.target.value } : item)),
                )
              }
            />
            <input
              className={INPUT_CLASS}
              type="password"
              autoComplete="new-password"
              aria-label="Chave de API adicional"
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
              onClick={() =>
                setField(
                  'credentials',
                  draft.credentials.filter((item) => item.id !== credential.id),
                )
              }
            >
              Remover chave
            </Button>
          </div>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setField('credentials', [...draft.credentials, { id: crypto.randomUUID(), name: '', apiKey: '' }])}>
          Adicionar chave
        </Button>
      </fieldset>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('console.authentication.fields.5f143d')}</div>
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Icon name="Plus" size="sm" />}
            onClick={() => setField('authFields', [...draft.authFields, createAuthFieldDraft()])}
          >
            {uiText('console.add.field.756c84')}
          </Button>
        </div>
        {draft.authFields.some((field) => field.configured) ? (
          <InlineStatus compact>{uiText('console.configured.fields.are.preserved.when.their.secret.value.is.710765')}</InlineStatus>
        ) : null}
        {draft.authFields.map((field, index) => (
          <div
            key={field.id}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 132px), 1fr)) auto',
              gap: 6,
              alignItems: 'end',
              minWidth: 0,
            }}
          >
            <Field label={uiText('components.destination.bd2fd9')}>
              <select
                className="lk-select lk-control-compact"
                aria-label={uiText('console.authentication.field.target.72498d')}
                value={field.target}
                onChange={(e) =>
                  updateAuthField(index, {
                    target: e.target.value as AuthFieldTarget,
                  })
                }
                style={{ ...inputStyle, width: '100%', minWidth: 0 }}
              >
                <option value="header">Header</option>
                <option value="query">Query</option>
                <option value="body">Body</option>
              </select>
            </Field>
            <Field label={uiText('console.field.name.7a6dd3')}>
              <input
                className={INPUT_CLASS}
                aria-label={uiText('console.authentication.field.name.dc0ce4')}
                placeholder="Authorization"
                value={field.name}
                onChange={(e) => updateAuthField(index, { name: e.target.value })}
                style={{ width: '100%', minWidth: 0 }}
              />
            </Field>
            <Field label={uiText('components.prefix.5be254')}>
              <input
                className={INPUT_CLASS}
                aria-label={uiText('console.authentication.field.prefix.c8b048')}
                placeholder="Bearer "
                value={field.prefix}
                onChange={(e) => updateAuthField(index, { prefix: e.target.value })}
                style={{ width: '100%', minWidth: 0 }}
              />
            </Field>
            <Field label={uiText('components.secret.value.d37ff1')}>
              <input
                className={INPUT_CLASS}
                type="password"
                aria-label={uiText('console.authentication.field.secret.value.4877f8')}
                placeholder={
                  field.configured ? uiText('components.leave.blank.to.preserve.the.saved.value.8b04ce') : uiText('components.paste.the.secret.value.9a117b')
                }
                value={field.value}
                onChange={(e) => updateAuthField(index, { value: e.target.value })}
                style={{ width: '100%', minWidth: 0 }}
              />
            </Field>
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
        ))}
      </div>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{label}</span>
      {children}
      {hint ? (
        <span
          style={{
            fontSize: 10.5,
            lineHeight: 1.35,
            color: 'var(--lk-fg-3)',
            overflowWrap: 'anywhere',
          }}
        >
          {hint}
        </span>
      ) : null}
    </div>
  );
}
