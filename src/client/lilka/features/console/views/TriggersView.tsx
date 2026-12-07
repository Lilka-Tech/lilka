import { Bolt } from 'lucide-react';
import type React from 'react';
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CollapsibleCard } from '@/client/lilka/components/molecules/Card';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { CronScheduleField } from '@/client/lilka/components/molecules/CronScheduleField';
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
import { ConversationDebugger } from '@/client/lilka/features/conversation-debugger/ConversationDebugger';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { RemoteAdministrationPanel } from '@/client/lilka/features/projects/harness/sections/RemoteAdministrationPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { projectAgencyTaskPath, projectWorkConversationPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import type { TriggerResponse } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

type WatchMode = 'file-edit' | 'folder-add-edit';

interface TriggerFormState {
  type: TriggerType | string;
  name: string;
  agencyId: string;
  targetType: 'agency' | 'agent' | 'conversation';
  agentId: string;
  conversationId: string;
  resumePrompt: string;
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
      setStatusMessage(uiText('components.trigger.created.bfa145'));
    },
    onError: (err) => setFormError(err.message || uiText('console.failed.to.create.the.trigger.fc19d7')),
  });
  const updateTrigger = trpc.triggerRouter.updateTrigger.useMutation({
    onSuccess: (trigger) => {
      void utils.triggerRouter.queryTriggers.invalidate({ projectId });
      void triggersQuery.refetch();
      if (trigger) setSelectedId(trigger.id);
      setIsCreating(false);
      setFormError(null);
      setStatusMessage(uiText('components.trigger.saved.24c87f'));
    },
    onError: (err) => setFormError(err.message || uiText('console.failed.to.update.the.trigger.3b7b31')),
  });
  const deleteTrigger = trpc.triggerRouter.deleteTrigger.useMutation({
    onSuccess: () => {
      void utils.triggerRouter.queryTriggers.invalidate({ projectId });
      void triggersQuery.refetch();
      setPendingDelete(null);
      setDeleteError(null);
      setSelectedId(null);
      setIsCreating(false);
      setStatusMessage(uiText('console.trigger.deleted.9d5628'));
    },
    onError: (err) => setDeleteError(err.message || uiText('console.failed.to.delete.the.trigger.d46901')),
  });

  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({ projectId }, { enabled: !!projectId });
  const conversations = conversationsQuery.data ?? [];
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
      return (
        form.name.trim() !== '' ||
        form.folderPath.trim() !== '' ||
        form.agencyId !== (agencies[0]?.id ?? '') ||
        form.type !== TriggerType.FILE_WATCH ||
        !!form.agentId ||
        !!form.conversationId ||
        !!form.resumePrompt
      );
    }
    if (!selected) return false;
    const original = formFromTrigger(selected);
    return (
      form.name !== original.name ||
      form.type !== original.type ||
      form.agencyId !== original.agencyId ||
      form.targetType !== original.targetType ||
      form.agentId !== original.agentId ||
      form.conversationId !== original.conversationId ||
      form.resumePrompt !== original.resumePrompt ||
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

  const refreshTriggers = useCallback(() => {
    void utils.triggerRouter.queryTriggers.invalidate({ projectId });
  }, [utils.triggerRouter.queryTriggers, projectId]);

  const handleSubmit = useCallback(() => {
    if (!isCreating && !form.name.trim()) {
      setFormError(uiText('console.the.trigger.name.cannot.be.empty.2cd840'));
      return;
    }
    const payload = buildPayload(form, !isCreating);
    if (!payload) {
      setFormError(requiredFieldMessage(form));
      return;
    }
    if (cronInvalid) {
      setFormError(uiText('console.fix.the.cron.expression.before.saving.the.trigger.0157db'));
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
          {uiText('console.refresh.7ed81f')}
        </Button>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={guardedStartCreate}>
          {uiText('console.new.trigger.caa770')}
        </Button>
        {(isCreating || selected) && (
          <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleSubmit} disabled={isSaving || cronInvalid}>
            {isSaving ? uiText('common.saving') : uiText('chat.save.93bf2d')}
          </Button>
        )}
      </div>
    ),
    [refreshTriggers, guardedStartCreate, isCreating, selected, isSaving, cronInvalid, handleSubmit],
  );

  return (
    <section style={embedded ? embeddedRootStyle : rootStyle} aria-label={uiText('components.agent.stack.triggers.f91d33')}>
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
      {!embedded ? (
        <TopBar icon="Bolt" title="Triggers" subtitle={uiText('console.triggers.for.files.schedules.and.system.events.882ad2')} right={headerActions} />
      ) : null}
      {embedded && headerActionsTarget ? createPortal(headerActions, headerActionsTarget) : null}

      {projectId ? <RemoteAdministrationPanel projectId={projectId} remoteProjectId={activeProject?.remoteId ?? null} /> : null}
      <div className="lk-triggers-split" style={splitStyle}>
        {/* ─── Left rail: trigger list ─── */}
        <aside className="lk-triggers-rail" style={railStyle} aria-label={uiText('components.trigger.list.84ef3e')}>
          <div style={railListStyle}>
            {statusMessage && (
              <InlineStatus tone="success" compact>
                {statusMessage}
              </InlineStatus>
            )}
            {triggersQuery.isLoading && <InlineStatus compact>{uiText('console.loading.triggers.e9975e')}</InlineStatus>}
            {triggersQuery.isError && (
              <InlineStatus tone="error" compact>
                {uiText('console.could.not.load.triggers.36b72d')}
              </InlineStatus>
            )}
            {activeProject?.isError && !triggersQuery.isLoading && (
              <InlineStatus tone="warning" compact>
                {uiText('console.agency.list.unavailable.5302f4')}
              </InlineStatus>
            )}
            {triggers.length === 0 && !isCreating && !triggersQuery.isLoading && !triggersQuery.isError ? (
              <EmptyState
                icon={Bolt}
                title={uiText('console.no.triggers.94ae70')}
                description={uiText('console.create.a.trigger.to.start.agencies.when.files.change.613b68')}
                actions={[{ label: uiText('console.new.trigger.caa770'), variant: 'primary', onClick: guardedStartCreate }]}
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
                        aria-label={uiText('console.edit.trigger.449f48', { value0: triggerDisplayName(trigger) })}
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
                            <Chip tone={trigger.isActive ? 'ok' : 'default'}>
                              {trigger.isActive ? uiText('components.active.8263fd') : uiText('components.paused.7f7e6f')}
                            </Chip>
                            {incomplete ? <Chip tone="err">{uiText('components.incomplete.94e6fb')}</Chip> : null}
                          </span>
                          <span
                            style={{
                              fontSize: 10.5,
                              color: targetLabel === uiText('console.not.linked.300ece') ? 'var(--lk-err)' : 'var(--lk-fg-3)',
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
          <section className="lk-triggers-editor" style={editorScrollStyle} aria-label={uiText('components.trigger.editor.e6ce8c')}>
            <div className="lk-console-tab-sections" style={editorContentStyle}>
              <style>{tabSectionsCss}</style>

              {/* Configuration card */}
              <CollapsibleCard
                defaultExpanded
                title={isCreating ? uiText('console.new.trigger.caa770') : selectedName || 'Trigger'}
                subtitle={uiText('console.name.type.agency.and.trigger.condition.934507')}
              >
                <div style={sectionBodyStyle}>
                  <div className="lk-triggers-field-grid" style={twoColumnFieldGridStyle}>
                    <Field label={uiText('account.name.13030d')}>
                      <input
                        value={form.name}
                        onChange={(event) => setFormValue(setForm, 'name', event.target.value)}
                        style={triggerInputStyle}
                        placeholder={uiText('console.trigger.name.fec265')}
                        aria-label={uiText('console.trigger.name.fec265')}
                        aria-required={!isCreating}
                        aria-invalid={!isCreating && !form.name.trim()}
                      />
                      {isCreating ? (
                        <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{uiText('console.if.left.blank.the.default.name.for.this.type.e2e583')}</span>
                      ) : null}
                    </Field>
                    <Field label={uiText('console.type.6cc619')}>
                      {isCreating || (selected && isEditableTriggerType(form.type)) ? (
                        <select
                          className="lk-select lk-control-compact"
                          value={form.type}
                          onChange={(event) => setFormValue(setForm, 'type', event.target.value)}
                          style={triggerInputStyle}
                          aria-label={uiText('console.trigger.type.e3a1db')}
                        >
                          <option value={TriggerType.FILE_WATCH}>{uiText('console.file.folder.b7a2a7')}</option>
                          <option value={TriggerType.CRON}>Cron</option>
                          <option value={TriggerType.IDLE}>{uiText('components.inactivity.924603')}</option>
                          <option value={TriggerType.AGENCY_TASK_COMPLETE}>{uiText('console.agency.task.de5a61')}</option>
                          <option value={TriggerType.RECORDING_COMPLETE}>{uiText('console.recording.finished.2968d0')}</option>
                          <option value={TriggerType.AGENT_RESPONSE_COMPLETE}>{uiText('console.agent.response.13f446')}</option>
                        </select>
                      ) : (
                        <div style={{ ...triggerInputStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Chip tone="info">{triggerTypeLabel(form.type)}</Chip>
                          {isSystemEventTriggerType(form.type) ? (
                            <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{uiText('components.managed.by.system.55bfd9')}</span>
                          ) : null}
                        </div>
                      )}
                    </Field>
                  </div>

                  <div className="lk-triggers-field-grid" style={twoColumnFieldGridStyle}>
                    {form.type === TriggerType.CRON && (
                      <>
                        <Field label={uiText('trigger.target.type')}>
                          <select
                            aria-label={uiText('trigger.target.type')}
                            value={form.targetType}
                            onChange={(event) => setFormValue(setForm, 'targetType', event.target.value as TriggerFormState['targetType'])}
                            style={triggerInputStyle}
                          >
                            <option value="agency">{uiText('trigger.target.agency')}</option>
                            <option value="agent">{uiText('trigger.target.agent')}</option>
                            <option value="conversation">{uiText('trigger.target.conversation')}</option>
                          </select>
                        </Field>
                        {form.targetType === 'agent' && (
                          <Field label={uiText('trigger.target.agent')}>
                            <select
                              aria-label={uiText('trigger.target.agent')}
                              value={form.agentId}
                              onChange={(event) => setFormValue(setForm, 'agentId', event.target.value)}
                              style={triggerInputStyle}
                            >
                              <option value="">{uiText('components.select.bbca6d')}</option>
                              {agents.map((agent) => (
                                <option key={agent.id} value={agent.id}>
                                  {agent.name}
                                </option>
                              ))}
                            </select>
                          </Field>
                        )}
                        {form.targetType === 'conversation' && (
                          <>
                            <Field label={uiText('trigger.target.conversation')}>
                              <select
                                aria-label={uiText('trigger.target.conversation')}
                                value={form.conversationId}
                                onChange={(event) => setFormValue(setForm, 'conversationId', event.target.value)}
                                style={triggerInputStyle}
                              >
                                <option value="">{uiText('components.select.bbca6d')}</option>
                                {conversations.map((conversation) => (
                                  <option key={conversation.id} value={conversation.id}>
                                    {conversation.title || conversation.id}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label={uiText('trigger.target.agent')}>
                              <select
                                aria-label={uiText('trigger.target.agent')}
                                value={form.agentId}
                                onChange={(event) => setFormValue(setForm, 'agentId', event.target.value)}
                                style={triggerInputStyle}
                              >
                                <option value="">{uiText('trigger.target.inheritAgent')}</option>
                                {agents.map((agent) => (
                                  <option key={agent.id} value={agent.id}>
                                    {agent.name}
                                  </option>
                                ))}
                              </select>
                            </Field>
                            <Field label={uiText('trigger.target.resumePrompt')}>
                              <textarea
                                aria-label={uiText('trigger.target.resumePrompt')}
                                value={form.resumePrompt}
                                onChange={(event) => setFormValue(setForm, 'resumePrompt', event.target.value)}
                                style={triggerInputStyle}
                              />
                            </Field>
                          </>
                        )}
                      </>
                    )}
                    {(form.type !== TriggerType.CRON || form.targetType === 'agency') && (
                      <Field
                        label={uiText('console.agency.af7982', {
                          value0:
                            form.type === TriggerType.FILE_WATCH ||
                            form.type === TriggerType.RECORDING_COMPLETE ||
                            form.type === TriggerType.IDLE ||
                            form.type === TriggerType.AGENCY_TASK_COMPLETE
                              ? uiText('console.required.5d54e4')
                              : '',
                        })}
                      >
                        <select
                          className="lk-select lk-control-compact"
                          value={form.agencyId}
                          onChange={(event) => setFormValue(setForm, 'agencyId', event.target.value)}
                          style={triggerInputStyle}
                          aria-label={uiText('console.agency.to.run.6ac74b')}
                          aria-required={
                            form.type === TriggerType.FILE_WATCH ||
                            form.type === TriggerType.RECORDING_COMPLETE ||
                            form.type === TriggerType.IDLE ||
                            form.type === TriggerType.AGENCY_TASK_COMPLETE
                          }
                          disabled={activeProject?.isEntitiesLoading || agencies.length === 0}
                        >
                          <option value="">{uiText('components.select.bbca6d')}</option>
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
                    )}
                    <Field label="Status">
                      <div style={{ ...triggerInputStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Toggle
                          on={form.isActive}
                          onChange={(checked) => setFormValue(setForm, 'isActive', checked)}
                          label={form.isActive ? uiText('components.active.8263fd') : uiText('components.paused.7f7e6f')}
                          ariaLabel={form.isActive ? uiText('console.pause.trigger.133572') : uiText('console.activate.trigger.7b13bf')}
                        />
                      </div>
                    </Field>
                  </div>

                  {form.type === TriggerType.FILE_WATCH && (
                    <>
                      <Field label={uiText('components.mode.0efb19')}>
                        <select
                          className="lk-select lk-control-compact"
                          value={form.watchMode}
                          onChange={(event) => setFormValue(setForm, 'watchMode', event.target.value as WatchMode)}
                          style={triggerInputStyle}
                          aria-label={uiText('components.watch.mode.fe80ed')}
                        >
                          <option value="file-edit">{uiText('console.file.edit.e7d111')}</option>
                          <option value="folder-add-edit">{uiText('console.folder.addition.or.edit.c61c3e')}</option>
                        </select>
                      </Field>
                      <Field
                        label={
                          form.watchMode === 'file-edit'
                            ? uiText('console.monitored.file.or.folder.required.b79469')
                            : uiText('console.monitored.folder.required.809f4d')
                        }
                      >
                        <input
                          value={form.folderPath}
                          onChange={(event) => setFormValue(setForm, 'folderPath', event.target.value)}
                          style={triggerInputStyle}
                          placeholder={uiText('console.path.to.folder.82215c')}
                          aria-label={
                            form.watchMode === 'file-edit' ? uiText('console.monitored.file.or.folder.b0dbf0') : uiText('components.watched.folder.cf1a41')
                          }
                        />
                      </Field>
                      <Field label={uiText('components.regex.filter.84014a')}>
                        <input
                          value={form.filePattern}
                          onChange={(event) => setFormValue(setForm, 'filePattern', event.target.value)}
                          style={triggerInputStyle}
                          placeholder=".*\\.ts"
                          aria-label={uiText('console.file.regex.filter.86c679')}
                        />
                      </Field>
                    </>
                  )}

                  {form.type === TriggerType.CRON && (
                    <>
                      <CronScheduleField
                        expression={form.cronExpression}
                        timezone={form.timezone}
                        onExpressionChange={(expression) => setFormValue(setForm, 'cronExpression', expression)}
                        onTimezoneChange={(timezone) => setFormValue(setForm, 'timezone', timezone)}
                        fieldStyle={triggerInputStyle}
                        invalid={cronInvalid}
                      />
                      {form.cronExpression.trim() && (
                        <Chip tone={cronValidation.isLoading ? 'default' : cronValidation.data?.valid ? 'ok' : 'err'}>
                          {cronValidation.isLoading
                            ? uiText('components.validating.cron.a7ff25')
                            : cronValidation.data?.valid
                              ? uiText('console.valid.cron.8e1034')
                              : uiText('console.invalid.cron.8223b6')}
                        </Chip>
                      )}
                    </>
                  )}

                  {form.type === TriggerType.IDLE && (
                    <Field label={uiText('console.idle.time.required.336516')}>
                      <input
                        value={form.idleDuration}
                        onChange={(event) => setFormValue(setForm, 'idleDuration', event.target.value)}
                        style={triggerInputStyle}
                        placeholder="30m"
                        aria-label={uiText('components.idle.time.3b6ec7')}
                      />
                      <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{uiText('components.format.30m.minutes.2h.hours.1d.days.a6c1bc')}</span>
                    </Field>
                  )}

                  {form.type === TriggerType.AGENCY_TASK_COMPLETE && (
                    <Field label={uiText('console.monitored.agency.required.146768')}>
                      <select
                        className="lk-select lk-control-compact"
                        value={form.sourceAgencyId}
                        onChange={(event) => setFormValue(setForm, 'sourceAgencyId', event.target.value)}
                        style={triggerInputStyle}
                        aria-label={uiText('console.agency.whose.task.will.be.monitored.e49c00')}
                        aria-required
                        disabled={activeProject?.isEntitiesLoading || agencies.length === 0}
                      >
                        <option value="">{uiText('components.select.bbca6d')}</option>
                        {agencies.map((agency) => (
                          <option key={agency.id} value={agency.id}>
                            {agency.name}
                          </option>
                        ))}
                      </select>
                      <span style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>
                        {uiText('console.the.trigger.fires.whenever.any.task.of.this.agency.d76a22')}
                      </span>
                    </Field>
                  )}

                  {isEventTriggerType(form.type) && isSystemEventTriggerType(form.type) ? (
                    <InlineStatus tone="info" compact>
                      {uiText('console.this.trigger.fires.automatically.on.system.events.you.can.a76f72')}
                    </InlineStatus>
                  ) : null}

                  {selected?.type === TriggerType.CRON && selected.scheduler && (
                    <div role="status" style={{ display: 'grid', gap: 6, fontSize: 12 }}>
                      <span>
                        {uiText('trigger.scheduler.next')}:{' '}
                        {!selected.isActive
                          ? uiText('components.paused.7f7e6f')
                          : selected.scheduler.registered && selected.scheduler.nextFireAt
                            ? new Date(selected.scheduler.nextFireAt).toLocaleString(undefined, { timeZone: selected.timezone || undefined }) +
                              ' (' +
                              (selected.timezone || 'local') +
                              ')'
                            : uiText('trigger.scheduler.unavailable')}
                      </span>
                      <span>
                        {uiText('trigger.scheduler.lastTask')}:{' '}
                        {selected.scheduler.lastAttemptAt
                          ? new Date(selected.scheduler.lastAttemptAt).toLocaleString() + ' · ' + selected.scheduler.lastTaskStatus
                          : uiText('trigger.scheduler.noTask')}
                      </span>
                      {selected.scheduler.lastTaskId && selected.scheduler.lastTaskAgencyId && (
                        <Link to={projectAgencyTaskPath(projectId, selected.scheduler.lastTaskAgencyId, selected.scheduler.lastTaskId)}>
                          {uiText('trigger.scheduler.openTask')}
                        </Link>
                      )}
                      {selected.scheduler.lastTaskId && !selected.scheduler.lastTaskAgencyId && (
                        <Button size="sm" onClick={() => setInspectedTaskId(selected.scheduler!.lastTaskId!)}>
                          {uiText('trigger.scheduler.openTask')}
                        </Button>
                      )}
                      {inspectedTaskId && (
                        <ConversationDebugger projectId={projectId} taskId={inspectedTaskId} compact onClose={() => setInspectedTaskId(null)} />
                      )}
                      {selected.scheduler.lastConversationId && (
                        <Link to={projectWorkConversationPath(projectId, selected.scheduler.lastConversationId)}>{uiText('trigger.target.conversation')}</Link>
                      )}
                      {selected.scheduler.lastErrorCode && <span>{selected.scheduler.lastErrorCode}</span>}
                      <small>{uiText('trigger.scheduler.coverage')}</small>
                    </div>
                  )}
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
              <CollapsibleCard
                defaultExpanded
                title={uiText('console.summary.ef8d51')}
                subtitle={uiText('console.target.condition.and.execution.status.90735e')}
              >
                <div style={{ ...panelStyle, display: 'grid', gap: 12, border: 0, padding: 0, background: 'transparent' }}>
                  <SummaryLine label={uiText('console.type.6cc619')} value={triggerTypeLabel(form.type)} />
                  <SummaryLine
                    label={uiText('components.destination.bd2fd9')}
                    value={
                      selected
                        ? triggerTargetLabel(selected, triggerLookup)
                        : form.agencyId
                          ? (agencyNameById.get(form.agencyId) ?? uiText('console.agency.not.found.e924a6'))
                          : uiText('console.not.linked.300ece')
                    }
                  />
                  <SummaryLine
                    label={uiText('components.triggering.dd2324')}
                    value={selected ? triggerDescription(selected) : triggerDescriptionFromForm(form)}
                  />
                  <SummaryLine label="Status" value={form.isActive ? uiText('components.active.8263fd') : uiText('components.paused.7f7e6f')} />
                  {selectedPauseReason ? <SummaryLine label={uiText('console.execution.52a6ac')} value={selectedPauseReason} /> : null}
                </div>
              </CollapsibleCard>

              {/* Danger zone: delete at bottom */}
              {!isCreating && selected && (
                <div style={dangerZoneStyle}>
                  <div style={{ display: 'grid', gap: 2 }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)' }}>{uiText('console.delete.trigger.6ad03c')}</span>
                    <span style={{ fontSize: 11, color: 'var(--lk-fg-3)' }}>{uiText('console.this.action.cannot.be.undone.the.trigger.will.be.a585a2')}</span>
                  </div>
                  <Button
                    size="sm"
                    leftIcon={<Icon name="Trash" size="sm" />}
                    disabled={deleteTrigger.isPending}
                    aria-label={uiText('console.delete.trigger.618528', { value0: selectedName })}
                    onClick={() => {
                      setDeleteError(null);
                      setStatusMessage(null);
                      setPendingDelete(selected);
                    }}
                    style={{ color: '#fff', background: 'var(--lk-err)', borderColor: 'var(--lk-err)', flexShrink: 0 }}
                  >
                    {deleteTrigger.isPending ? uiText('components.deleting.8cd49b') : uiText('chat.delete.8e7c13')}
                  </Button>
                </div>
              )}
            </div>
          </section>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, background: 'var(--lk-bg-2)' }}>
            <EmptyState
              icon={Bolt}
              title={uiText('components.choose.or.create.a.trigger.140de9')}
              description={uiText('console.the.editor.shows.the.agency.status.and.trigger.condition.e1a99f')}
              actions={[{ label: uiText('console.new.trigger.caa770'), variant: 'primary', onClick: guardedStartCreate }]}
            />
          </div>
        )}
      </div>

      {/* Delete confirmation dialog */}
      {pendingDelete && (
        <ConfirmDialog
          isOpen={true}
          title={uiText('console.delete.trigger.226eea')}
          message={uiText('console.this.removes.and.stops.new.firings.of.this.6589e3', { value0: triggerDisplayName(pendingDelete) })}
          confirmLabel={uiText('console.delete.ac552f', { value0: triggerDisplayName(pendingDelete) })}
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
          title={uiText('console.unsaved.changes.2dc981')}
          message={uiText('console.you.have.unsaved.changes.leave.without.saving.cdbcef')}
          confirmLabel={uiText('console.leave.without.saving.989ee4')}
          cancelLabel={uiText('components.continue.editing.802b93')}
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
    targetType: 'agency',
    agentId: '',
    conversationId: '',
    resumePrompt: '',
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
    targetType: trigger.conversationId ? 'conversation' : trigger.agentId ? 'agent' : 'agency',
    agentId: trigger.agentId ?? '',
    conversationId: trigger.conversationId ?? '',
    resumePrompt: trigger.resumePrompt ?? '',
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

function buildPayload(form: TriggerFormState, updating = false) {
  const name = form.name.trim();
  const agencyId = form.agencyId.trim();
  const base = {
    name: name || undefined,
    type: form.type,
    agencyId: agencyId || undefined,
    isActive: form.isActive,
    ...(updating && form.type !== TriggerType.CRON ? { agentId: null, conversationId: null, resumePrompt: null } : {}),
  };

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
      filePattern: form.filePattern.trim() || (updating ? null : undefined),
      cronExpression: null,
      timezone: null,
    };
  }

  if (form.type === TriggerType.CRON) {
    const cronExpression = form.cronExpression.trim();
    if (!cronExpression) return null;
    const targetId = (form.targetType === 'agency' ? agencyId : form.targetType === 'agent' ? form.agentId : form.conversationId).trim();
    if (!targetId) return null;
    return {
      ...base,
      agencyId: form.targetType === 'agency' ? targetId : updating ? null : undefined,
      agentId: form.targetType === 'agent' ? targetId : form.targetType === 'conversation' && form.agentId ? form.agentId : updating ? null : undefined,
      conversationId: form.targetType === 'conversation' ? targetId : updating ? null : undefined,
      resumePrompt: form.targetType === 'conversation' ? form.resumePrompt : updating ? null : undefined,
      folderPath: null,
      watchForAdditions: false,
      watchForModifications: false,
      filePattern: null,
      cronExpression,
      timezone: form.timezone.trim() || (updating ? null : undefined),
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
    if (!form.agencyId.trim()) return uiText('console.select.the.agency.this.trigger.will.run.95bf38');
  } else if (form.type === TriggerType.CRON) {
    if (!(form.targetType === 'agency' ? form.agencyId : form.targetType === 'agent' ? form.agentId : form.conversationId).trim())
      return uiText('trigger.target.select');
  } else if (form.type === TriggerType.IDLE) {
    if (!form.idleDuration.trim()) return uiText('components.enter.the.idle.time.e.g.30m.2h.1d.c02177');
    if (!form.agencyId.trim()) return uiText('console.select.the.agency.to.run.after.an.idle.period.a2b040');
  } else if (form.type === TriggerType.AGENCY_TASK_COMPLETE) {
    if (!form.sourceAgencyId.trim()) return uiText('console.select.the.monitored.agency.c8cfa8');
    if (!form.agencyId.trim()) return uiText('console.select.the.agency.to.run.66fb5e');
  } else if (isEventTriggerType(form.type) && !form.agencyId.trim()) {
    return uiText('console.link.an.agency.or.agent.so.the.trigger.can.e4d30e');
  }

  if (form.type === TriggerType.FILE_WATCH && !form.folderPath.trim()) {
    return uiText('console.enter.the.path.this.trigger.will.monitor.f31762');
  }
  if (form.type === TriggerType.CRON && !form.cronExpression.trim()) {
    return uiText('console.enter.the.cron.expression.before.saving.the.trigger.2f2b01');
  }
  return uiText('console.complete.the.required.fields.before.saving.the.trigger.416070');
}

function triggerDescriptionFromForm(form: TriggerFormState): string {
  if (form.type === TriggerType.IDLE)
    return uiText('console.no.messages.for.6074d7', { value0: form.idleDuration.trim() || uiText('console.duration.not.set.f70b53') });
  if (form.type === TriggerType.AGENCY_TASK_COMPLETE) return uiText('console.when.the.monitored.agency.s.task.finishes.85db1f');
  return triggerDescription({
    type: form.type as TriggerType,
    cronExpression: form.cronExpression,
    folderPath: form.folderPath,
    watchForAdditions: form.watchMode === 'folder-add-edit',
    watchForModifications: true,
  });
}
