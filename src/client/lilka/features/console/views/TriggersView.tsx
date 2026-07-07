import { Bolt } from 'lucide-react';
import type React from 'react';
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import type { IconName } from '@/client/lilka/components/atoms/Icon';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import type { TriggerResponse } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';

type TriggerType = 'file-watch' | 'cron' | 'recording-complete';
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
}

const rootStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg)',
};

const embeddedRootStyle: CSSProperties = {
  ...rootStyle,
  width: '100%',
};

const splitStyle: CSSProperties = {
  flex: 1,
  display: 'grid',
  gridTemplateColumns: '320px minmax(0, 1fr)',
  minHeight: 0,
  minWidth: 0,
};

const railStyle: CSSProperties = {
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  minWidth: 0,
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
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'transparent',
  borderRadius: 8,
  minHeight: 44,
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
  minWidth: 0,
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
  minWidth: 0,
};

const fieldStyle: CSSProperties = {
  display: 'grid',
  gap: 6,
};

const labelStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  color: 'var(--lk-fg-3)',
};

const twoColumnFieldGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(140px, 180px)',
  gap: 12,
  minWidth: 0,
};

const actionButtonStyle: CSSProperties = {
  minHeight: 44,
};

const triggerInputStyle: CSSProperties = {
  ...inputStyle,
  height: 44,
  minHeight: 44,
};

const spacerStyle: CSSProperties = {
  flex: '1 1 80px',
};

export interface TriggersViewProps {
  initialTriggerId?: string | null;
  embedded?: boolean;
  onRegisterActions?: (actions: React.ReactNode | null) => void;
}

export function TriggersView({ initialTriggerId = null, embedded = false, onRegisterActions }: TriggersViewProps) {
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
  const agencyNameById = useMemo(() => new Map<string, string>(agencies.map((agency) => [agency.id, agency.name])), [agencies]);
  const selected = useMemo(() => triggers.find((trigger) => trigger.id === selectedId) ?? null, [selectedId, triggers]);
  const selectedName = selected ? triggerDisplayName(selected) : '';
  const cronValidation = trpc.triggerRouter.validateCronExpression.useQuery(
    { expression: form.cronExpression },
    { enabled: form.type === 'cron' && form.cronExpression.trim().length > 0 },
  );
  const cronInvalid = form.type === 'cron' && form.cronExpression.trim().length > 0 && cronValidation.data?.valid === false;

  useEffect(() => {
    if (isCreating) return;
    if (initialTriggerId && triggers.some((trigger) => trigger.id === initialTriggerId)) {
      setSelectedId(initialTriggerId);
      return;
    }
    if (!selected && triggers[0]) setSelectedId(triggers[0].id);
  }, [initialTriggerId, isCreating, selected, triggers]);

  useEffect(() => {
    if (isCreating) return;
    if (selected) setForm(formFromTrigger(selected));
  }, [isCreating, selected]);

  useEffect(() => {
    if (!isCreating) return;
    setForm(emptyForm(agencies[0]?.id));
  }, [agencies, isCreating]);

  const startCreate = useCallback(() => {
    setIsCreating(true);
    setSelectedId(null);
    setForm(emptyForm(agencies[0]?.id));
    setFormError(null);
    setStatusMessage(null);
  }, [agencies]);

  const refreshTriggers = useCallback(() => {
    void utils.triggerRouter.queryTriggers.invalidate();
  }, [utils.triggerRouter.queryTriggers]);

  const handleSubmit = () => {
    const payload = buildPayload(form);
    if (!payload) {
      setFormError(requiredFieldMessage(form));
      return;
    }
    if (cronInvalid) {
      setFormError('Corrija a expressão cron antes de salvar o trigger.');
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

  const headerActions = useMemo(
    () => (
      <>
        <Button size="sm" leftIcon={<Icon name="Refresh" size="sm" />} style={actionButtonStyle} onClick={refreshTriggers}>
          Atualizar
        </Button>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} style={actionButtonStyle} onClick={startCreate}>
          Novo trigger
        </Button>
      </>
    ),
    [refreshTriggers, startCreate],
  );

  useEffect(() => {
    if (!embedded || !onRegisterActions) return;
    onRegisterActions(headerActions);
    return () => onRegisterActions(null);
  }, [embedded, headerActions, onRegisterActions]);

  return (
    <section style={embedded ? embeddedRootStyle : rootStyle} aria-label="Triggers do Agent Stack">
      <style>{`
        @media (max-width: 760px) {
          .lk-triggers-split {
            grid-template-columns: minmax(0, 1fr) !important;
            overflow: auto !important;
          }

          .lk-triggers-rail {
            border-right: 0 !important;
            border-bottom: 1px solid var(--lk-border) !important;
            max-height: 34vh !important;
          }

          .lk-triggers-editor {
            grid-template-columns: minmax(0, 1fr) !important;
            padding: 12px !important;
            overflow: visible !important;
          }

          .lk-triggers-field-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
        }
      `}</style>
      {!embedded ? <TopBar icon="Bolt" title="Triggers" subtitle="Disparos por arquivo e cron." right={headerActions} /> : null}

      <div className="lk-triggers-split" style={splitStyle}>
        <aside className="lk-triggers-rail" style={railStyle} aria-label="Lista de triggers">
          <div style={railListStyle}>
            {statusMessage && (
              <InlineStatus tone="success" compact>
                {statusMessage}
              </InlineStatus>
            )}
            {triggersQuery.isLoading && <InlineStatus compact>Carregando triggers por arquivo e cron.</InlineStatus>}
            {triggersQuery.isError && (
              <InlineStatus tone="error" compact>
                Não foi possível carregar triggers. Atualize a Console antes de editar disparos.
              </InlineStatus>
            )}
            {agenciesQuery.isError && !triggersQuery.isLoading && (
              <InlineStatus tone="warning" compact>
                A lista de agências não carregou. Triggers existentes podem ser revisados, mas criar um novo exige uma agência.
              </InlineStatus>
            )}
            {triggers.length === 0 && !isCreating && !triggersQuery.isLoading && !triggersQuery.isError ? (
              <EmptyState
                icon={Bolt}
                title="Crie um disparo de agência"
                description="Use triggers para iniciar uma agência quando um arquivo mudar ou em um horário definido por cron."
                actions={[{ label: 'Novo trigger', variant: 'primary', onClick: startCreate }]}
              />
            ) : (
              triggers.map((trigger) => {
                const active = trigger.id === selectedId && !isCreating;
                const agencyName = trigger.agencyId ? agencyNameById.get(trigger.agencyId) : null;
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
                    aria-current={active ? 'true' : undefined}
                    aria-label={`Editar trigger ${triggerDisplayName(trigger)}`}
                    title={triggerDisplayName(trigger)}
                  >
                    <Icon name={iconForType(trigger.type as TriggerType)} size="sm" style={{ marginTop: 2, color: 'var(--lk-fg-3)' }} />
                    <span style={{ display: 'grid', gap: 6, minWidth: 0, flex: 1 }}>
                      <span style={{ fontSize: 13, lineHeight: 1.35, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {trigger.name || typeLabel(trigger.type as TriggerType)}
                      </span>
                      <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <Chip tone={trigger.isActive ? 'ok' : 'default'}>{trigger.isActive ? 'Ativo' : 'Pausado'}</Chip>
                        <Chip>{typeLabel(trigger.type as TriggerType)}</Chip>
                      </span>
                      {agencyName ? (
                        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {agencyName}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {isCreating || selected ? (
          <section className="lk-triggers-editor" style={editorStyle} aria-label="Editor de trigger">
            <div style={{ ...panelStyle, display: 'grid', gap: 14 }}>
              <div className="lk-triggers-field-grid" style={twoColumnFieldGridStyle}>
                <Field label="Nome">
                  <input
                    value={form.name}
                    onChange={(event) => setFormValue(setForm, 'name', event.target.value)}
                    style={triggerInputStyle}
                    placeholder="Nome do trigger"
                    aria-label="Nome do trigger"
                  />
                </Field>
                <Field label="Tipo">
                  <select
                    value={form.type}
                    onChange={(event) => setFormValue(setForm, 'type', event.target.value as TriggerType)}
                    style={triggerInputStyle}
                    aria-label="Tipo de trigger"
                  >
                    <option value="file-watch">Arquivo/Pasta</option>
                    <option value="cron">Cron</option>
                    <option value="recording-complete">Gravação finalizada</option>
                  </select>
                </Field>
              </div>

              <div className="lk-triggers-field-grid" style={twoColumnFieldGridStyle}>
                <Field label="Agência">
                  <select
                    value={form.agencyId}
                    onChange={(event) => setFormValue(setForm, 'agencyId', event.target.value)}
                    style={triggerInputStyle}
                    aria-label="Agência que será executada"
                    disabled={agenciesQuery.isLoading || agencies.length === 0}
                  >
                    <option value="">Selecione...</option>
                    {agencies.map((agency) => (
                      <option key={agency.id} value={agency.id}>
                        {agency.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Status">
                  <div style={{ ...triggerInputStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Toggle
                      on={form.isActive}
                      onChange={(checked) => setFormValue(setForm, 'isActive', checked)}
                      label={form.isActive ? 'Ativo' : 'Pausado'}
                      ariaLabel={form.isActive ? 'Pausar trigger' : 'Ativar trigger'}
                    />
                  </div>
                </Field>
              </div>

              {form.type === 'file-watch' && (
                <>
                  <Field label="Modo">
                    <select
                      value={form.watchMode}
                      onChange={(event) => setFormValue(setForm, 'watchMode', event.target.value as WatchMode)}
                      style={triggerInputStyle}
                      aria-label="Modo de monitoramento"
                    >
                      <option value="file-edit">Edição de arquivo</option>
                      <option value="folder-add-edit">Adição ou edição em pasta</option>
                    </select>
                  </Field>
                  <Field label={form.watchMode === 'file-edit' ? 'Arquivo ou pasta monitorada' : 'Pasta monitorada'}>
                    <input
                      value={form.folderPath}
                      onChange={(event) => setFormValue(setForm, 'folderPath', event.target.value)}
                      style={triggerInputStyle}
                      placeholder="/caminho/para/pasta"
                      aria-label={form.watchMode === 'file-edit' ? 'Arquivo ou pasta monitorada' : 'Pasta monitorada'}
                    />
                  </Field>
                  <Field label="Filtro regex">
                    <input
                      value={form.filePattern}
                      onChange={(event) => setFormValue(setForm, 'filePattern', event.target.value)}
                      style={triggerInputStyle}
                      placeholder=".*\\.ts"
                      aria-label="Filtro regex de arquivos"
                    />
                  </Field>
                </>
              )}

              {form.type === 'cron' && (
                <>
                  <div className="lk-triggers-field-grid" style={twoColumnFieldGridStyle}>
                    <Field label="Expressão cron">
                      <input
                        value={form.cronExpression}
                        onChange={(event) => setFormValue(setForm, 'cronExpression', event.target.value)}
                        style={triggerInputStyle}
                        placeholder="0 9 * * 1-5"
                        aria-label="Expressão cron"
                        aria-invalid={cronInvalid}
                      />
                    </Field>
                    <Field label="Timezone">
                      <input
                        value={form.timezone}
                        onChange={(event) => setFormValue(setForm, 'timezone', event.target.value)}
                        style={triggerInputStyle}
                        placeholder="America/Sao_Paulo"
                        aria-label="Timezone do trigger"
                      />
                    </Field>
                  </div>
                  {form.cronExpression.trim() && (
                    <Chip tone={cronValidation.isLoading ? 'default' : cronValidation.data?.valid ? 'ok' : 'err'}>
                      {cronValidation.isLoading ? 'Validando cron' : cronValidation.data?.valid ? 'Cron válido' : 'Cron inválido'}
                    </Chip>
                  )}
                </>
              )}

              {formError && (
                <InlineStatus tone="error" compact>
                  {formError}
                </InlineStatus>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                {!isCreating && selected && (
                  <Button
                    size="sm"
                    leftIcon={<Icon name="Trash" size="sm" />}
                    disabled={deleteTrigger.isPending}
                    aria-label={`Excluir trigger ${selectedName}`}
                    style={actionButtonStyle}
                    onClick={() => {
                      setDeleteError(null);
                      setStatusMessage(null);
                      setPendingDelete(selected);
                    }}
                  >
                    {deleteTrigger.isPending ? 'Excluindo trigger' : 'Excluir trigger'}
                  </Button>
                )}
                <span style={spacerStyle} />
                <Button size="sm" style={actionButtonStyle} onClick={() => (isCreating ? startCreate() : selected && setForm(formFromTrigger(selected)))}>
                  Descartar alterações
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Icon name="Check" size="sm" />}
                  onClick={handleSubmit}
                  disabled={createTrigger.isPending || updateTrigger.isPending || cronInvalid}
                  style={actionButtonStyle}
                >
                  {createTrigger.isPending || updateTrigger.isPending ? 'Salvando trigger' : 'Salvar trigger'}
                </Button>
              </div>
            </div>

            <aside style={{ ...panelStyle, display: 'grid', gap: 12, alignSelf: 'start' }}>
              <h3 style={{ margin: 0, fontSize: 13 }}>Resumo</h3>
              <SummaryLine label="Tipo" value={typeLabel(form.type)} />
              <SummaryLine label="Agência" value={form.agencyId ? (agencyNameById.get(form.agencyId) ?? 'Agência não encontrada') : 'Não vinculada'} />
              <SummaryLine label="Disparo" value={triggerDescription(form)} />
              <SummaryLine label="Status" value={form.isActive ? 'Ativo' : 'Pausado'} />
            </aside>
          </section>
        ) : (
          <EmptyState
            icon={Bolt}
            title="Escolha ou crie um trigger"
            description="O editor mostra agência, status, condição de disparo e resumo antes de salvar."
            actions={[{ label: 'Novo trigger', variant: 'primary', onClick: startCreate }]}
          />
        )}
      </div>

      {pendingDelete && (
        <ConfirmDialog
          isOpen={true}
          title="Excluir trigger?"
          message={`Isso remove "${triggerDisplayName(pendingDelete)}" e interrompe novos disparos desse trigger.`}
          confirmLabel={`Excluir ${triggerDisplayName(pendingDelete)}`}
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
    </section>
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
  };
}

function formFromTrigger(trigger: TriggerResponse): TriggerFormState {
  return {
    type: trigger.type as TriggerType,
    name: trigger.name ?? '',
    agencyId: trigger.agencyId ?? '',
    isActive: trigger.isActive,
    watchMode: trigger.watchForAdditions && trigger.watchForModifications ? 'folder-add-edit' : 'file-edit',
    folderPath: trigger.folderPath ?? '',
    filePattern: trigger.filePattern ?? '',
    cronExpression: trigger.cronExpression ?? '',
    timezone: trigger.timezone ?? '',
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
    };
  }
  if (form.type === 'recording-complete') {
    return { ...base };
  }
  return null;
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
  if (type === 'recording-complete') return 'Gravação finalizada';
  return 'Arquivo/Pasta';
}

function triggerDisplayName(trigger: TriggerResponse): string {
  return trigger.name?.trim() || typeLabel(trigger.type as TriggerType);
}

function requiredFieldMessage(form: TriggerFormState): string {
  if (!form.agencyId.trim()) return 'Selecione a agência que será executada pelo trigger.';
  if (form.type === 'file-watch' && !form.folderPath.trim()) return 'Informe o caminho que será monitorado pelo trigger.';
  if (form.type === 'cron' && !form.cronExpression.trim()) return 'Informe a expressão cron antes de salvar o trigger.';
  return 'Preencha os campos obrigatórios antes de salvar o trigger.';
}

function iconForType(type: TriggerType): IconName {
  if (type === 'cron') return 'Clock';
  if (type === 'recording-complete') return 'Film';
  return 'Folder';
}

function triggerDescription(form: TriggerFormState): string {
  if (form.type === 'recording-complete') return 'Ao finalizar e salvar uma gravação';
  if (form.type === 'cron') return form.cronExpression || 'Cron não definido';
  if (form.watchMode === 'file-edit') return `Edição em ${form.folderPath || 'arquivo/pasta não definido'}`;
  return `Adição ou edição em ${form.folderPath || 'pasta não definida'}`;
}
