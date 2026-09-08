import { Bolt } from 'lucide-react';
import type React from 'react';
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import {
  getPauseReason,
  getTriggerExecutionStatus,
  getTriggerIssues,
  groupTriggersByType,
  isEditableTriggerType,
  isEventTriggerType,
  isSystemEventTriggerType,
  isTriggerIncomplete,
  requiredAgencyFieldHint,
  triggerDescription,
  triggerDisplayName,
  triggerTargetLabel,
  triggerTypeIcon,
  triggerTypeLabel,
  triggerTypeSectionLabel,
} from '@/client/lilka/features/console/triggerPresentation';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { trpc } from '@/client/lilka/service';
import type { TriggerResponse } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

type WatchMode = 'file-edit' | 'folder-add-edit';

interface TriggerFormState {
  type: TriggerType | string;
  name: string;
  agencyId: string;
  isActive: boolean;
  watchMode: WatchMode;
  folderPath: string;
  filePattern: string;
  cronExpression: string;
  timezone: string;
  idleDuration: string;
  sourceAgencyId: string;
}

/* ─── Styles ─── */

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
  gridTemplateColumns: '280px minmax(0, 1fr)',
  minHeight: 0,
  minWidth: 0,
};

const railStyle: CSSProperties = {
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  minWidth: 0,
};

const railListStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  padding: '12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const triggerButtonStyle: CSSProperties = {
  width: '100%',
  borderWidth: 1,
  borderStyle: 'solid',
  borderColor: 'transparent',
  borderRadius: 8,
  minHeight: 44,
  padding: '10px 12px',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 10,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  transition: 'background 0.15s, border-color 0.15s',
};

const editorScrollStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
  background: 'var(--lk-bg-2)',
};

const editorContentStyle: CSSProperties = {
  padding: '24px clamp(20px, 4vw, 32px)',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  minWidth: 0,
  maxWidth: 740,
  margin: '0 auto',
  width: '100%',
  boxSizing: 'border-box',
};

const sectionBodyStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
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
  textTransform: 'uppercase',
  letterSpacing: '0.02em',
};

const twoColumnFieldGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(140px, 180px)',
  gap: 12,
  minWidth: 0,
};

const triggerInputStyle: CSSProperties = {
  ...inputStyle,
  height: 40,
  minHeight: 40,
};

const dangerZoneStyle: CSSProperties = {
  marginTop: 12,
  padding: 16,
  borderRadius: 8,
  border: '1px solid color-mix(in srgb, var(--lk-err) 30%, var(--lk-border))',
  background: 'color-mix(in srgb, var(--lk-err) 4%, var(--lk-bg))',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
};

const tabSectionsCss = `
.lk-console-tab-sections > * {
  flex-shrink: 0;
  min-width: 0;
}
`;

export interface TriggersViewProps {
  initialTriggerId?: string | null;
  embedded?: boolean;
  headerActionsTarget?: HTMLElement | null;
}

export function TriggersView({ initialTriggerId = null, embedded = false, headerActionsTarget = null }: TriggersViewProps) {
  const navigate = useNavigate();
  const activeProject = useOptionalActiveProject();
  const projectId = activeProject?.projectId ?? '';
  const utils = trpc.useUtils();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState<TriggerFormState>(() => emptyForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<TriggerResponse | null>(null);
  const [showUnsavedDialog, setShowUnsavedDialog] = useState(false);
  const pendingNavigationRef = useRef<(() => void) | null>(null);

  const triggersQuery = trpc.triggerRouter.queryTriggers.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const createTrigger = trpc.triggerRouter.createTrigger.useMutation({
    onSuccess: (trigger) => {
      void utils.triggerRouter.queryTriggers.invalidate({ projectId });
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
      void utils.triggerRouter.queryTriggers.invalidate({ projectId });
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
      void utils.triggerRouter.queryTriggers.invalidate({ projectId });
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
  const agencies = activeProject?.scope?.linkedAgencies ?? [];
  const agents = activeProject?.scope?.linkedAgents ?? [];
  const agencyNameById = useMemo(() => new Map<string, string>(agencies.map((agency) => [agency.id, agency.name])), [agencies]);
  const agentNameById = useMemo(() => new Map<string, string>(agents.map((agent) => [agent.id, agent.name])), [agents]);
  const triggerLookup = useMemo(() => ({ agencyNameById, agentNameById }), [agencyNameById, agentNameById]);
  const triggerGroups = useMemo(() => groupTriggersByType(triggers), [triggers]);
  const selected = useMemo(() => triggers.find((trigger) => trigger.id === selectedId) ?? null, [selectedId, triggers]);
  const selectedName = selected ? triggerDisplayName(selected) : '';
  const selectedIssues = useMemo(() => (selected ? getTriggerIssues(selected, triggerLookup) : []), [selected, triggerLookup]);
  const selectedExecutionStatus = useMemo(() => (selected ? getTriggerExecutionStatus(selected, triggerLookup) : null), [selected, triggerLookup]);
  const selectedPauseReason = useMemo(() => (selected ? getPauseReason(selected, triggerLookup) : null), [selected, triggerLookup]);
  const cronValidation = trpc.triggerRouter.validateCronExpression.useQuery(
    { expression: form.cronExpression },
    { enabled: form.type === TriggerType.CRON && form.cronExpression.trim().length > 0 },
  );
  const cronInvalid = form.type === TriggerType.CRON && form.cronExpression.trim().length > 0 && cronValidation.data?.valid === false;

  // ─── Unsaved changes detection ───
  const hasUnsavedChanges = useMemo(() => {
    if (isCreating) {
      // For new triggers, any non-empty field means unsaved
      return form.name.trim() !== '' || form.folderPath.trim() !== '' || form.agencyId !== (agencies[0]?.id ?? '');
    }
    if (!selected) return false;
    const original = formFromTrigger(selected);
    return (
      form.name !== original.name ||
      form.type !== original.type ||
      form.agencyId !== original.agencyId ||
      form.isActive !== original.isActive ||
      form.watchMode !== original.watchMode ||
      form.folderPath !== original.folderPath ||
      form.filePattern !== original.filePattern ||
      form.cronExpression !== original.cronExpression ||
      form.timezone !== original.timezone ||
      form.idleDuration !== original.idleDuration ||
      form.sourceAgencyId !== original.sourceAgencyId
    );
  }, [form, selected, isCreating, agencies]);

  // Browser beforeunload guard
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges]);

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

  /** Attempt to select a different trigger — show warning if unsaved */
  const guardedSelectTrigger = useCallback(
    (triggerId: string) => {
      if (hasUnsavedChanges) {
        pendingNavigationRef.current = () => {
          setSelectedId(triggerId);
          setIsCreating(false);
          setFormError(null);
        };
        setShowUnsavedDialog(true);
        return;
      }
      setSelectedId(triggerId);
      setIsCreating(false);
      setFormError(null);
    },
    [hasUnsavedChanges],
  );

  /** Attempt to start creating — show warning if unsaved */
  const guardedStartCreate = useCallback(() => {
    if (hasUnsavedChanges) {
      pendingNavigationRef.current = () => {
        setIsCreating(true);
        setSelectedId(null);
        setForm(emptyForm(agencies[0]?.id));
        setFormError(null);
        setStatusMessage(null);
      };
      setShowUnsavedDialog(true);
      return;
    }
    startCreate();
  }, [hasUnsavedChanges, startCreate, agencies]);

  const openWebhookTriggers = useCallback(() => {
    const open = () => navigate('/cloud?section=endpoints');
    if (hasUnsavedChanges) {
      pendingNavigationRef.current = open;
      setShowUnsavedDialog(true);
      return;
    }
    open();
  }, [hasUnsavedChanges, navigate]);

  const refreshTriggers = useCallback(() => {
    void utils.triggerRouter.queryTriggers.invalidate({ projectId });
  }, [utils.triggerRouter.queryTriggers, projectId]);

  const handleSubmit = useCallback(() => {
    if (!isCreating && !form.name.trim()) {
      setFormError('Nome do trigger não pode ser vazio.');
      return;
    }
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
      createTrigger.mutate({ projectId, ...payload } as never);
      return;
    }
    if (!selected) return;
    updateTrigger.mutate({ projectId, id: selected.id, ...payload } as never);
  }, [createTrigger, cronInvalid, form, isCreating, projectId, selected, updateTrigger]);

  // ─── Header actions (registered to parent shell in embedded mode) ───
  const isSaving = createTrigger.isPending || updateTrigger.isPending;

  const headerActions = useMemo(
    () => (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Button size="sm" leftIcon={<Icon name="Refresh" size="sm" />} onClick={refreshTriggers}>
          Atualizar
        </Button>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={guardedStartCreate}>
          Novo trigger
        </Button>
        {(isCreating || selected) && (
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleSubmit} disabled={isSaving || cronInvalid}>
            {isSaving ? 'Salvando...' : 'Salvar'}
          </Button>
        )}
      </div>
    ),
    [refreshTriggers, guardedStartCreate, isCreating, selected, isSaving, cronInvalid, handleSubmit],
  );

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
            padding: 0 !important;
            overflow: visible !important;
          }

          .lk-triggers-field-grid {
            grid-template-columns: minmax(0, 1fr) !important;
          }
        }
      `}</style>
      {!embedded ? <TopBar icon="Bolt" title="Triggers" subtitle="Disparos por arquivo, cron e eventos do sistema." right={headerActions} /> : null}
      {embedded && headerActionsTarget ? createPortal(headerActions, headerActionsTarget) : null}

      <div className="lk-triggers-split" style={splitStyle}>
        {/* ─── Left rail: trigger list ─── */}
        <aside className="lk-triggers-rail" style={railStyle} aria-label="Lista de triggers">
          <div style={railListStyle}>
            <button
              type="button"
              onClick={openWebhookTriggers}
              style={{
                ...triggerButtonStyle,
                borderColor: 'var(--lk-border)',
                background: 'var(--lk-bg-2)',
              }}
              aria-label="Configurar trigger webhook Pro"
            >
              <Icon name="Web" size="sm" style={{ marginTop: 2, color: 'var(--lk-accent)' }} />
              <span style={{ display: 'grid', gap: 4, minWidth: 0, flex: 1 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 }}>
                  Webhook <Chip tone="info">Pro</Chip>
                </span>
                <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', lineHeight: 1.35 }}>Dispare uma agência por uma URL autenticada.</span>
              </span>
            </button>
            {statusMessage && (
              <InlineStatus tone="success" compact>
                {statusMessage}
              </InlineStatus>
            )}
            {triggersQuery.isLoading && <InlineStatus compact>Carregando triggers...</InlineStatus>}
            {triggersQuery.isError && (
              <InlineStatus tone="error" compact>
                Não foi possível carregar triggers.
              </InlineStatus>
            )}
            {activeProject?.isError && !triggersQuery.isLoading && (
              <InlineStatus tone="warning" compact>
                Lista de agências indisponível.
              </InlineStatus>
            )}
            {triggers.length === 0 && !isCreating && !triggersQuery.isLoading && !triggersQuery.isError ? (
              <EmptyState
                icon={Bolt}
                title="Nenhum trigger"
                description="Crie um trigger para iniciar agências quando arquivos mudarem ou em horário definido."
                actions={[{ label: 'Novo trigger', variant: 'primary', onClick: guardedStartCreate }]}
              />
            ) : (
              triggerGroups.map((group) => (
                <div key={group.type} style={{ display: 'grid', gap: 6 }}>
                  <div
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      color: 'var(--lk-fg-3)',
                      padding: '4px 4px 2px',
                    }}
                  >
                    {triggerTypeSectionLabel(group.type)}
                  </div>
                  {group.triggers.map((trigger) => {
                    const active = trigger.id === selectedId && !isCreating;
                    const incomplete = isTriggerIncomplete(trigger, triggerLookup);
                    const issues = getTriggerIssues(trigger, triggerLookup);
                    const pauseReason = getPauseReason(trigger, triggerLookup);
                    const targetLabel = triggerTargetLabel(trigger, triggerLookup);

                    return (
                      <button
                        key={trigger.id}
                        type="button"
                        onClick={() => {
                          guardedSelectTrigger(trigger.id);
                        }}
                        style={{
                          ...triggerButtonStyle,
                          background: active ? 'var(--lk-bg-2)' : 'transparent',
                          borderColor: active ? 'var(--lk-border)' : incomplete ? 'color-mix(in srgb, var(--lk-err) 35%, var(--lk-border))' : 'transparent',
                        }}
                        aria-current={active ? 'true' : undefined}
                        aria-label={`Editar trigger ${triggerDisplayName(trigger)}`}
                        title={triggerDisplayName(trigger)}
                      >
                        <Icon
                          name={incomplete ? 'Flag' : triggerTypeIcon(trigger.type)}
                          size="sm"
                          style={{ marginTop: 2, color: incomplete ? 'var(--lk-err)' : 'var(--lk-fg-3)' }}
                        />
                        <span style={{ display: 'grid', gap: 4, minWidth: 0, flex: 1 }}>
                          <span
                            style={{ fontSize: 12.5, lineHeight: 1.35, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                          >
                            {triggerDisplayName(trigger)}
                          </span>
                          <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <Chip tone={trigger.isActive ? 'ok' : 'default'}>{trigger.isActive ? 'Ativo' : 'Pausado'}</Chip>
                            {incomplete ? <Chip tone="err">Incompleto</Chip> : null}
                          </span>
                          <span
                            style={{
                              fontSize: 10.5,
                              color: targetLabel === 'Não vinculado' ? 'var(--lk-err)' : 'var(--lk-fg-3)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {targetLabel}
                          </span>
                          {pauseReason ? (
                            <span style={{ fontSize: 10, color: 'var(--lk-fg-3)', lineHeight: 1.35 }}>{pauseReason}</span>
                          ) : issues.some((issue) => issue.severity === 'error') ? (
                            <span style={{ fontSize: 10, color: 'var(--lk-err)', lineHeight: 1.35 }}>
                              {issues.find((issue) => issue.severity === 'error')?.message}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </aside>

        {/* ─── Right side: editor ─── */}
        {isCreating || selected ? (
          <section className="lk-triggers-editor" style={editorScrollStyle} aria-label="Editor de trigger">
            <div className="lk-console-tab-sections" style={editorContentStyle}>
              <style>{tabSectionsCss}</style>

              {/* Configuration card */}
              <CollapsibleCard
                defaultExpanded
                title={isCreating ? 'Novo trigger' : selectedName || 'Trigger'}
                subtitle="Nome, tipo, agência e condição de disparo"
              >
                <div style={sectionBodyStyle}>
                  <div className="lk-triggers-field-grid" style={twoColumnFieldGridStyle}>
                    <Field label="Nome">
                      <input
                        value={form.name}
                        onChange={(event) => setFormValue(setForm, 'name', event.target.value)}
                        style={triggerInputStyle}
                        placeholder="Nome do trigger"
                        aria-label="Nome do trigger"
                        aria-required={!isCreating}
                        aria-invalid={!isCreating && !form.name.trim()}
                      />
                      {isCreating ? <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Se ficar vazio, será usado o nome padrão do tipo.</span> : null}
                    </Field>
                    <Field label="Tipo">
                      {isCreating || (selected && isEditableTriggerType(form.type)) ? (
                        <select
                          value={form.type}
                          onChange={(event) => setFormValue(setForm, 'type', event.target.value)}
                          style={triggerInputStyle}
                          aria-label="Tipo de trigger"
                        >
                          <option value={TriggerType.FILE_WATCH}>Arquivo/Pasta</option>
                          <option value={TriggerType.CRON}>Cron</option>
                          <option value={TriggerType.IDLE}>Inatividade</option>
                          <option value={TriggerType.AGENCY_TASK_COMPLETE}>Task de agência</option>
                          <option value={TriggerType.RECORDING_COMPLETE}>Gravação finalizada</option>
                          <option value={TriggerType.AGENT_RESPONSE_COMPLETE}>Resposta do agente</option>
                        </select>
                      ) : (
                        <div style={{ ...triggerInputStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Chip tone="info">{triggerTypeLabel(form.type)}</Chip>
                          {isSystemEventTriggerType(form.type) ? <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Gerenciado pelo sistema</span> : null}
                        </div>
                      )}
                    </Field>
                  </div>

                  <div className="lk-triggers-field-grid" style={twoColumnFieldGridStyle}>
                    <Field
                      label={`Agência${form.type === TriggerType.FILE_WATCH || form.type === TriggerType.RECORDING_COMPLETE || form.type === TriggerType.IDLE || form.type === TriggerType.AGENCY_TASK_COMPLETE ? ' (obrigatório)' : ''}`}
                    >
                      <select
                        value={form.agencyId}
                        onChange={(event) => setFormValue(setForm, 'agencyId', event.target.value)}
                        style={triggerInputStyle}
                        aria-label="Agência que será executada"
                        aria-required={
                          form.type === TriggerType.FILE_WATCH ||
                          form.type === TriggerType.RECORDING_COMPLETE ||
                          form.type === TriggerType.IDLE ||
                          form.type === TriggerType.AGENCY_TASK_COMPLETE
                        }
                        disabled={activeProject?.isEntitiesLoading || agencies.length === 0}
                      >
                        <option value="">Selecione...</option>
                        {agencies.map((agency) => (
                          <option key={agency.id} value={agency.id}>
                            {agency.name}
                          </option>
                        ))}
                      </select>
                      {form.type !== TriggerType.FILE_WATCH && form.type !== TriggerType.RECORDING_COMPLETE ? (
                        <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{requiredAgencyFieldHint(form.type)}</span>
                      ) : null}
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

                  {form.type === TriggerType.FILE_WATCH && (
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
                      <Field label={form.watchMode === 'file-edit' ? 'Arquivo ou pasta monitorada (obrigatório)' : 'Pasta monitorada (obrigatório)'}>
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

                  {form.type === TriggerType.CRON && (
                    <>
                      <div className="lk-triggers-field-grid" style={twoColumnFieldGridStyle}>
                        <Field label="Expressão cron (obrigatório)">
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

                  {form.type === TriggerType.IDLE && (
                    <Field label="Tempo de inatividade (obrigatório)">
                      <input
                        value={form.idleDuration}
                        onChange={(event) => setFormValue(setForm, 'idleDuration', event.target.value)}
                        style={triggerInputStyle}
                        placeholder="30m"
                        aria-label="Tempo de inatividade"
                      />
                      <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>Formato: 30m (minutos), 2h (horas), 1d (dias)</span>
                    </Field>
                  )}

                  {form.type === TriggerType.AGENCY_TASK_COMPLETE && (
                    <Field label="Agência monitorada (obrigatório)">
                      <select
                        value={form.sourceAgencyId}
                        onChange={(event) => setFormValue(setForm, 'sourceAgencyId', event.target.value)}
                        style={triggerInputStyle}
                        aria-label="Agência cuja task será monitorada"
                        aria-required
                        disabled={activeProject?.isEntitiesLoading || agencies.length === 0}
                      >
                        <option value="">Selecione...</option>
                        {agencies.map((agency) => (
                          <option key={agency.id} value={agency.id}>
                            {agency.name}
                          </option>
                        ))}
                      </select>
                      <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>Quando qualquer task desta agência finalizar, o trigger dispara.</span>
                    </Field>
                  )}

                  {isEventTriggerType(form.type) && isSystemEventTriggerType(form.type) ? (
                    <InlineStatus tone="info" compact>
                      Este trigger dispara automaticamente em eventos do sistema. Você pode pausá-lo ou vincular uma agência.
                    </InlineStatus>
                  ) : null}

                  {selectedExecutionStatus ? (
                    <InlineStatus tone={selectedPauseReason || selectedIssues.some((issue) => issue.severity === 'error') ? 'warning' : 'success'} compact>
                      {selectedExecutionStatus}
                    </InlineStatus>
                  ) : null}

                  {formError && (
                    <InlineStatus tone="error" compact>
                      {formError}
                    </InlineStatus>
                  )}
                </div>
              </CollapsibleCard>

              {/* Summary card */}
              <CollapsibleCard defaultExpanded title="Resumo" subtitle="Destino, disparo e status de execução">
                <div style={{ ...panelStyle, display: 'grid', gap: 12, border: 0, padding: 0, background: 'transparent' }}>
                  <SummaryLine label="Tipo" value={triggerTypeLabel(form.type)} />
                  <SummaryLine
                    label="Destino"
                    value={
                      selected
                        ? triggerTargetLabel(selected, triggerLookup)
                        : form.agencyId
                          ? (agencyNameById.get(form.agencyId) ?? 'Agência não encontrada')
                          : 'Não vinculado'
                    }
                  />
                  <SummaryLine label="Disparo" value={selected ? triggerDescription(selected) : triggerDescriptionFromForm(form)} />
                  <SummaryLine label="Status" value={form.isActive ? 'Ativo' : 'Pausado'} />
                  {selectedPauseReason ? <SummaryLine label="Execução" value={selectedPauseReason} /> : null}
                </div>
              </CollapsibleCard>

              {/* Danger zone: delete at bottom */}
              {!isCreating && selected && (
                <div style={dangerZoneStyle}>
                  <div style={{ display: 'grid', gap: 2 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)' }}>Excluir trigger</span>
                    <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>Esta ação é irreversível. O trigger será removido permanentemente.</span>
                  </div>
                  <Button
                    size="sm"
                    leftIcon={<Icon name="Trash" size="sm" />}
                    disabled={deleteTrigger.isPending}
                    aria-label={`Excluir trigger ${selectedName}`}
                    onClick={() => {
                      setDeleteError(null);
                      setStatusMessage(null);
                      setPendingDelete(selected);
                    }}
                    style={{ color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)', flexShrink: 0 }}
                  >
                    {deleteTrigger.isPending ? 'Excluindo...' : 'Excluir'}
                  </Button>
                </div>
              )}
            </div>
          </section>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, background: 'var(--lk-bg-2)' }}>
            <EmptyState
              icon={Bolt}
              title="Escolha ou crie um trigger"
              description="O editor mostra agência, status e condição de disparo."
              actions={[{ label: 'Novo trigger', variant: 'primary', onClick: guardedStartCreate }]}
            />
          </div>
        )}
      </div>

      {/* Delete confirmation dialog */}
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
          onConfirm={() => deleteTrigger.mutate({ projectId, id: pendingDelete.id })}
        />
      )}

      {/* Unsaved changes warning dialog */}
      {showUnsavedDialog && (
        <ConfirmDialog
          isOpen={true}
          title="Alterações não salvas"
          message="Você tem alterações que não foram salvas. Deseja sair sem salvar?"
          confirmLabel="Sair sem salvar"
          cancelLabel="Continuar editando"
          variant="danger"
          onCancel={() => {
            setShowUnsavedDialog(false);
            pendingNavigationRef.current = null;
          }}
          onConfirm={() => {
            setShowUnsavedDialog(false);
            const action = pendingNavigationRef.current;
            pendingNavigationRef.current = null;
            action?.();
          }}
        />
      )}
    </section>
  );
}

/* ─── Helper components ─── */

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

/* ─── Utility functions ─── */

function emptyForm(agencyId = ''): TriggerFormState {
  return {
    type: TriggerType.FILE_WATCH,
    name: '',
    agencyId,
    isActive: true,
    watchMode: 'folder-add-edit',
    folderPath: '',
    filePattern: '',
    cronExpression: '0 9 * * 1-5',
    timezone: 'America/Sao_Paulo',
    idleDuration: '30m',
    sourceAgencyId: '',
  };
}

function formFromTrigger(trigger: TriggerResponse): TriggerFormState {
  return {
    type: trigger.type,
    name: trigger.name ?? '',
    agencyId: trigger.agencyId ?? '',
    isActive: trigger.isActive,
    watchMode: trigger.watchForAdditions && trigger.watchForModifications ? 'folder-add-edit' : 'file-edit',
    folderPath: trigger.folderPath ?? '',
    filePattern: trigger.filePattern ?? '',
    cronExpression: trigger.cronExpression ?? '',
    timezone: trigger.timezone ?? '',
    idleDuration: trigger.idleDuration ?? '',
    sourceAgencyId: trigger.sourceAgencyId ?? '',
  };
}

function buildPayload(form: TriggerFormState) {
  const name = form.name.trim();
  const agencyId = form.agencyId.trim();
  const base = { name: name || undefined, type: form.type, agencyId: agencyId || undefined, isActive: form.isActive };

  if (form.type === TriggerType.FILE_WATCH) {
    if (!agencyId) return null;
    const folderPath = form.folderPath.trim();
    if (!folderPath) return null;
    return {
      ...base,
      agencyId,
      folderPath,
      watchForAdditions: form.watchMode === 'folder-add-edit',
      watchForModifications: true,
      filePattern: form.filePattern.trim() || undefined,
      cronExpression: null,
      timezone: null,
    };
  }

  if (form.type === TriggerType.CRON) {
    const cronExpression = form.cronExpression.trim();
    if (!cronExpression) return null;
    if (!agencyId) return null;
    return {
      ...base,
      agencyId,
      folderPath: null,
      watchForAdditions: false,
      watchForModifications: false,
      filePattern: null,
      cronExpression,
      timezone: form.timezone.trim() || null,
    };
  }

  if (form.type === TriggerType.IDLE) {
    const idleDuration = form.idleDuration.trim();
    if (!idleDuration) return null;
    if (!agencyId) return null;
    return {
      ...base,
      agencyId,
      idleDuration,
    };
  }

  if (form.type === TriggerType.AGENCY_TASK_COMPLETE) {
    const sourceAgencyId = form.sourceAgencyId.trim();
    if (!sourceAgencyId) return null;
    if (!agencyId) return null;
    return {
      ...base,
      agencyId,
      sourceAgencyId,
    };
  }

  if (form.type === TriggerType.RECORDING_COMPLETE) {
    if (!agencyId) return null;
    return { ...base, agencyId };
  }

  if (isEventTriggerType(form.type)) {
    if (!agencyId) return null;
    return { ...base, agencyId };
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

function requiredFieldMessage(form: TriggerFormState): string {
  if (form.type === TriggerType.FILE_WATCH || form.type === TriggerType.RECORDING_COMPLETE) {
    if (!form.agencyId.trim()) return 'Selecione a agência que será executada pelo trigger.';
  } else if (form.type === TriggerType.CRON) {
    if (!form.agencyId.trim()) return 'Selecione a agência vinculada ao cron.';
  } else if (form.type === TriggerType.IDLE) {
    if (!form.idleDuration.trim()) return 'Informe o tempo de inatividade (ex: 30m, 2h, 1d).';
    if (!form.agencyId.trim()) return 'Selecione a agência que será executada após inatividade.';
  } else if (form.type === TriggerType.AGENCY_TASK_COMPLETE) {
    if (!form.sourceAgencyId.trim()) return 'Selecione a agência monitorada.';
    if (!form.agencyId.trim()) return 'Selecione a agência que será executada.';
  } else if (isEventTriggerType(form.type) && !form.agencyId.trim()) {
    return 'Vincule uma agência ou agente para que o trigger possa executar.';
  }

  if (form.type === TriggerType.FILE_WATCH && !form.folderPath.trim()) {
    return 'Informe o caminho que será monitorado pelo trigger.';
  }
  if (form.type === TriggerType.CRON && !form.cronExpression.trim()) {
    return 'Informe a expressão cron antes de salvar o trigger.';
  }
  return 'Preencha os campos obrigatórios antes de salvar o trigger.';
}

function triggerDescriptionFromForm(form: TriggerFormState): string {
  if (form.type === TriggerType.IDLE) return `Sem mensagens por ${form.idleDuration.trim() || 'tempo não definido'}`;
  if (form.type === TriggerType.AGENCY_TASK_COMPLETE) return 'Quando task da agência monitorada finalizar';
  return triggerDescription({
    type: form.type as TriggerType,
    cronExpression: form.cronExpression,
    folderPath: form.folderPath,
    watchForAdditions: form.watchMode === 'folder-add-edit',
    watchForModifications: true,
  });
}
