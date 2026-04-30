import { Bolt } from 'lucide-react';
import type React from 'react';
import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { Breadcrumb } from '@/client/lilka/components/molecules/Breadcrumb';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { config } from '@/client/lilka/config';
import { trpc } from '@/client/lilka/service';
import type { TriggerResponse } from '@/server/lilka/triggers/inbound/response-dtos/trigger.response-dto';

type TriggerType = 'file-watch' | 'cron' | 'webhook';
type WatchMode = 'file-edit' | 'folder-add-edit';

interface TriggerFormState {
  type: TriggerType;
  name: string;
  agencyId: string;
  isActive: boolean;
  watchMode: WatchMode;
  folderPath: string;
  filePattern: string;
  cronExpression: string;
  timezone: string;
  webhookSlug: string;
  webhookSecret: string;
}

const splitStyle: CSSProperties = {
  flex: 1,
  display: 'grid',
  gridTemplateColumns: '320px minmax(0, 1fr)',
  minHeight: 0,
};

const railStyle: CSSProperties = {
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
};

const railListStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '10px',
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
};

const triggerButtonStyle: CSSProperties = {
  width: '100%',
  border: '1px solid transparent',
  borderRadius: 8,
  padding: '11px 12px',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 12,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
};

const editorStyle: CSSProperties = {
  padding: 20,
  overflow: 'auto',
  minHeight: 0,
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) 320px',
  gap: 14,
  alignContent: 'start',
};

const panelStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  padding: 14,
};

const fieldStyle: CSSProperties = {
  display: 'grid',
  gap: 6,
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  color: 'var(--lk-fg-3)',
  textTransform: 'uppercase',
};

const helperStyle: CSSProperties = {
  fontSize: 11.5,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
};

const webhookBaseUrl = config.trpcUrl.replace(/\/trpc\/?$/u, '');

export function TriggersView() {
  const utils = trpc.useUtils();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState<TriggerFormState>(() => emptyForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<TriggerResponse | null>(null);

  const triggersQuery = trpc.triggerRouter.queryTriggers.useQuery();
  const agenciesQuery = trpc.agencyRouter.queryAgencies.useQuery();
  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: (trigger) => {
      void utils.triggerRouter.queryTriggers.invalidate();
      void triggersQuery.refetch();
      setSelectedId(trigger.id);
      setIsCreating(false);
      setFormError(null);
      setStatusMessage('Trigger criado.');
    },
    onError: (err) => setFormError(err.message || 'Falha ao criar trigger.'),
  });
  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: (trigger) => {
      void utils.triggerRouter.queryTriggers.invalidate();
      void triggersQuery.refetch();
      if (trigger) setSelectedId(trigger.id);
      setIsCreating(false);
      setFormError(null);
      setStatusMessage('Trigger salvo.');
    },
    onError: (err) => setFormError(err.message || 'Falha ao atualizar trigger.'),
  });
  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => {
      void utils.triggerRouter.queryTriggers.invalidate();
      void triggersQuery.refetch();
      setPendingDelete(null);
      setDeleteError(null);
      setSelectedId(null);
      setIsCreating(false);
      setStatusMessage('Trigger excluído.');
    },
    onError: (err) => setDeleteError(err.message || 'Falha ao excluir trigger.'),
  });

  const triggers = triggersQuery.data ?? [];
  const agencies = agenciesQuery.data ?? [];
  const selected = useMemo(() => triggers.find((trigger) => trigger.id === selectedId) ?? null, [selectedId, triggers]);
  const cronValidation = trpc.triggerRouter.validateCronExpression.useQuery(
    { expression: form.cronExpression },
    { enabled: form.type === 'cron' && form.cronExpression.trim().length > 0 },
  );

  useEffect(() => {
    if (isCreating) return;
    if (!selected && triggers[0]) setSelectedId(triggers[0].id);
  }, [isCreating, selected, triggers]);

  useEffect(() => {
    if (isCreating) return;
    if (selected) setForm(formFromTrigger(selected));
  }, [isCreating, selected]);

  useEffect(() => {
    if (!isCreating) return;
    setForm(emptyForm(agencies[0]?.id));
  }, [agencies, isCreating]);

  const startCreate = () => {
    setIsCreating(true);
    setSelectedId(null);
    setForm(emptyForm(agencies[0]?.id));
    setFormError(null);
    setStatusMessage(null);
  };

  const handleSubmit = () => {
    const payload = buildPayload(form);
    if (!payload) {
      setFormError('Selecione uma agência e preencha os campos obrigatórios.');
      return;
    }
    setFormError(null);
    setStatusMessage(null);
    if (isCreating) {
      createTrigger.mutate(payload as never);
      return;
    }
    if (!selected) return;
    updateTrigger.mutate({ id: selected.id, ...payload } as never);
  };

  const endpoint = form.webhookSlug.trim() ? `${webhookBaseUrl}/webhook/triggers/${form.webhookSlug.trim()}` : null;

  return (
    <>
      <TopBar
        title={<Breadcrumb items={['Triggers', isCreating ? 'Novo trigger' : selected?.name || selected?.type || 'Biblioteca']} />}
        right={
          <>
            <Button size="sm" leftIcon={<Icon name="Refresh" size="sm" />} onClick={() => void utils.triggerRouter.queryTriggers.invalidate()}>
              Atualizar
            </Button>
            <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={startCreate}>
              Novo trigger
            </Button>
          </>
        }
      />

      <div style={splitStyle}>
        <aside style={railStyle} aria-label="Lista de triggers">
          <div style={railListStyle}>
            {statusMessage && <div style={{ color: 'var(--lk-ok)', fontSize: 12, padding: '0 2px' }}>{statusMessage}</div>}
            {triggers.length === 0 && !isCreating ? (
              <EmptyState icon={Bolt} title="Nenhum trigger" description="Crie um trigger para disparar uma agência por arquivo, cron ou webhook." />
            ) : (
              triggers.map((trigger) => {
                const active = trigger.id === selectedId && !isCreating;
                return (
                  <button
                    key={trigger.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(trigger.id);
                      setIsCreating(false);
                      setFormError(null);
                    }}
                    style={{
                      ...triggerButtonStyle,
                      background: active ? 'var(--lk-panel)' : 'transparent',
                      borderColor: active ? 'var(--lk-border)' : 'transparent',
                    }}
                  >
                    <Icon name={iconForType(trigger.type)} size="sm" style={{ marginTop: 2, color: 'var(--lk-fg-3)' }} />
                    <span style={{ display: 'grid', gap: 6, minWidth: 0, flex: 1 }}>
                      <span style={{ fontSize: 13, lineHeight: 1.35, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {trigger.name || typeLabel(trigger.type)}
                      </span>
                      <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <Chip tone={trigger.isActive ? 'ok' : 'default'}>{trigger.isActive ? 'Ativo' : 'Pausado'}</Chip>
                        <Chip>{typeLabel(trigger.type)}</Chip>
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {isCreating || selected ? (
          <section style={editorStyle} aria-label="Editor de trigger">
            <div style={{ ...panelStyle, display: 'grid', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 180px', gap: 12 }}>
                <Field label="Nome">
                  <input
                    value={form.name}
                    onChange={(event) => setFormValue(setForm, 'name', event.target.value)}
                    style={inputStyle}
                    placeholder="Nome do trigger"
                  />
                </Field>
                <Field label="Tipo">
                  <select value={form.type} onChange={(event) => setFormValue(setForm, 'type', event.target.value as TriggerType)} style={inputStyle}>
                    <option value="file-watch">Arquivo/Pasta</option>
                    <option value="cron">Cron</option>
                    <option value="webhook">Webhook</option>
                  </select>
                </Field>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 12 }}>
                <Field label="Agência">
                  <select value={form.agencyId} onChange={(event) => setFormValue(setForm, 'agencyId', event.target.value)} style={inputStyle}>
                    <option value="">Selecione...</option>
                    {agencies.map((agency) => (
                      <option key={agency.id} value={agency.id}>
                        {agency.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Status">
                  <div style={{ ...inputStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Toggle on={form.isActive} onChange={(checked) => setFormValue(setForm, 'isActive', checked)} label="Ativo" ariaLabel="Ativar trigger" />
                  </div>
                </Field>
              </div>

              {form.type === 'file-watch' && (
                <>
                  <Field label="Modo">
                    <select value={form.watchMode} onChange={(event) => setFormValue(setForm, 'watchMode', event.target.value as WatchMode)} style={inputStyle}>
                      <option value="file-edit">Edição de arquivo</option>
                      <option value="folder-add-edit">Adição ou edição em pasta</option>
                    </select>
                  </Field>
                  <Field label={form.watchMode === 'file-edit' ? 'Arquivo ou pasta monitorada' : 'Pasta monitorada'}>
                    <input
                      value={form.folderPath}
                      onChange={(event) => setFormValue(setForm, 'folderPath', event.target.value)}
                      style={inputStyle}
                      placeholder="/caminho/para/pasta"
                    />
                  </Field>
                  <Field label="Filtro regex">
                    <input
                      value={form.filePattern}
                      onChange={(event) => setFormValue(setForm, 'filePattern', event.target.value)}
                      style={inputStyle}
                      placeholder=".*\\.ts"
                    />
                  </Field>
                </>
              )}

              {form.type === 'cron' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 180px', gap: 12 }}>
                    <Field label="Expressão cron">
                      <input
                        value={form.cronExpression}
                        onChange={(event) => setFormValue(setForm, 'cronExpression', event.target.value)}
                        style={inputStyle}
                        placeholder="0 9 * * 1-5"
                      />
                    </Field>
                    <Field label="Timezone">
                      <input
                        value={form.timezone}
                        onChange={(event) => setFormValue(setForm, 'timezone', event.target.value)}
                        style={inputStyle}
                        placeholder="America/Sao_Paulo"
                      />
                    </Field>
                  </div>
                  {form.cronExpression.trim() && (
                    <Chip tone={cronValidation.data?.valid ? 'ok' : 'err'}>{cronValidation.data?.valid ? 'Cron válido' : 'Cron inválido'}</Chip>
                  )}
                </>
              )}

              {form.type === 'webhook' && (
                <>
                  <Field label="Slug">
                    <input
                      value={form.webhookSlug}
                      onChange={(event) => setFormValue(setForm, 'webhookSlug', slugify(event.target.value))}
                      style={inputStyle}
                      placeholder="pedido-criado"
                    />
                  </Field>
                  <Field label="Segredo">
                    <input
                      value={form.webhookSecret}
                      onChange={(event) => setFormValue(setForm, 'webhookSecret', event.target.value)}
                      style={inputStyle}
                      placeholder="Opcional"
                    />
                  </Field>
                  {endpoint && (
                    <div style={{ ...panelStyle, background: 'var(--lk-bg-2)', display: 'grid', gap: 8 }}>
                      <span style={labelStyle}>Endpoint</span>
                      <code style={{ fontSize: 12, color: 'var(--lk-fg)', wordBreak: 'break-all' }}>{endpoint}</code>
                      <span style={helperStyle}>Use POST e envie o segredo no header x-lilka-webhook-secret, na query secret ou no corpo.</span>
                    </div>
                  )}
                </>
              )}

              {formError && <p style={{ margin: 0, color: 'var(--lk-err)', fontSize: 12 }}>{formError}</p>}

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                {!isCreating && selected && (
                  <Button
                    size="sm"
                    leftIcon={<Icon name="Trash" size="sm" />}
                    disabled={deleteTrigger.isPending}
                    onClick={() => {
                      setDeleteError(null);
                      setStatusMessage(null);
                      setPendingDelete(selected);
                    }}
                  >
                    {deleteTrigger.isPending ? 'Excluindo...' : 'Excluir'}
                  </Button>
                )}
                <span style={{ flex: 1 }} />
                <Button size="sm" onClick={() => (isCreating ? startCreate() : selected && setForm(formFromTrigger(selected)))}>
                  Descartar
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Icon name="Check" size="sm" />}
                  onClick={handleSubmit}
                  disabled={createTrigger.isPending || updateTrigger.isPending}
                >
                  Salvar
                </Button>
              </div>
            </div>

            <aside style={{ ...panelStyle, display: 'grid', gap: 12, alignSelf: 'start' }}>
              <h3 style={{ margin: 0, fontSize: 13 }}>Resumo</h3>
              <SummaryLine label="Tipo" value={typeLabel(form.type)} />
              <SummaryLine label="Disparo" value={triggerDescription(form)} />
              <SummaryLine label="Status" value={form.isActive ? 'Ativo' : 'Pausado'} />
              {form.type === 'webhook' && endpoint && <SummaryLine label="Endpoint" value={endpoint} />}
            </aside>
          </section>
        ) : (
          <EmptyState icon={Bolt} title="Selecione um trigger" description="Escolha um item na lista ou crie um novo trigger." />
        )}
      </div>

      {pendingDelete && (
        <ConfirmDialog
          isOpen={true}
          title="Excluir trigger?"
          message={`Isso remove "${pendingDelete.name || typeLabel(pendingDelete.type)}" e interrompe novos disparos.`}
          confirmLabel="Excluir"
          variant="danger"
          isPending={deleteTrigger.isPending}
          errorMessage={deleteError}
          onCancel={() => {
            if (deleteTrigger.isPending) return;
            setPendingDelete(null);
            setDeleteError(null);
          }}
          onConfirm={() => deleteTrigger.mutate({ id: pendingDelete.id })}
        />
      )}
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={fieldStyle}>
      <span style={labelStyle}>{label}</span>
      {children}
    </div>
  );
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      <span style={labelStyle}>{label}</span>
      <span style={{ fontSize: 12.5, color: 'var(--lk-fg)', wordBreak: 'break-word' }}>{value}</span>
    </div>
  );
}

function emptyForm(agencyId = ''): TriggerFormState {
  return {
    type: 'file-watch',
    name: '',
    agencyId,
    isActive: true,
    watchMode: 'folder-add-edit',
    folderPath: '',
    filePattern: '',
    cronExpression: '0 9 * * 1-5',
    timezone: 'America/Sao_Paulo',
    webhookSlug: '',
    webhookSecret: '',
  };
}

function formFromTrigger(trigger: TriggerResponse): TriggerFormState {
  return {
    type: trigger.type,
    name: trigger.name ?? '',
    agencyId: trigger.agencyId,
    isActive: trigger.isActive,
    watchMode: trigger.watchForAdditions && trigger.watchForModifications ? 'folder-add-edit' : 'file-edit',
    folderPath: trigger.folderPath ?? '',
    filePattern: trigger.filePattern ?? '',
    cronExpression: trigger.cronExpression ?? '',
    timezone: trigger.timezone ?? '',
    webhookSlug: trigger.webhookSlug ?? '',
    webhookSecret: trigger.webhookSecret ?? '',
  };
}

function buildPayload(form: TriggerFormState) {
  const name = form.name.trim();
  const agencyId = form.agencyId.trim();
  if (!agencyId) return null;
  const base = { name: name || undefined, type: form.type, agencyId, isActive: form.isActive };
  if (form.type === 'file-watch') {
    const folderPath = form.folderPath.trim();
    if (!folderPath) return null;
    return {
      ...base,
      folderPath,
      watchForAdditions: form.watchMode === 'folder-add-edit',
      watchForModifications: true,
      filePattern: form.filePattern.trim() || undefined,
      cronExpression: null,
      timezone: null,
      webhookSlug: null,
      webhookSecret: null,
    };
  }
  if (form.type === 'cron') {
    const cronExpression = form.cronExpression.trim();
    if (!cronExpression) return null;
    return {
      ...base,
      folderPath: null,
      watchForAdditions: false,
      watchForModifications: false,
      filePattern: null,
      cronExpression,
      timezone: form.timezone.trim() || null,
      webhookSlug: null,
      webhookSecret: null,
    };
  }
  return {
    ...base,
    folderPath: null,
    watchForAdditions: false,
    watchForModifications: false,
    filePattern: null,
    cronExpression: null,
    timezone: null,
    webhookSlug: form.webhookSlug.trim() || undefined,
    webhookSecret: form.webhookSecret.trim() || undefined,
  };
}

function setFormValue<TKey extends keyof TriggerFormState>(
  setForm: React.Dispatch<React.SetStateAction<TriggerFormState>>,
  key: TKey,
  value: TriggerFormState[TKey],
) {
  setForm((current) => ({ ...current, [key]: value }));
}

function typeLabel(type: TriggerType): string {
  if (type === 'cron') return 'Cron';
  if (type === 'webhook') return 'Webhook';
  return 'Arquivo/Pasta';
}

function iconForType(type: TriggerType): IconName {
  if (type === 'cron') return 'Clock';
  if (type === 'webhook') return 'Web';
  return 'Folder';
}

function triggerDescription(form: TriggerFormState): string {
  if (form.type === 'cron') return form.cronExpression || 'Cron não definido';
  if (form.type === 'webhook') return form.webhookSlug ? `/webhook/triggers/${form.webhookSlug}` : 'Webhook sem slug';
  if (form.watchMode === 'file-edit') return `Edição em ${form.folderPath || 'arquivo/pasta não definido'}`;
  return `Adição ou edição em ${form.folderPath || 'pasta não definida'}`;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
}
