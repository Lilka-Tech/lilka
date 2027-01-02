import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Chip } from '@/client/lilka/components/atoms/Chip';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { CronScheduleField } from '@/client/lilka/components/molecules/CronScheduleField';
import { FormField } from '@/client/lilka/components/molecules/FormField/FormField';
import { FormSelect } from '@/client/lilka/components/molecules/FormField/FormSelect';
import { Toggle } from '@/client/lilka/components/molecules/Toggle';
import { TopBar } from '@/client/lilka/components/molecules/TopBar';
import { EditorialListItem, EditorialPanel, editorialStyles } from '@/client/lilka/components/ui/EditorialSurface';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Grid, Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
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
  triggerTypeLabel,
  triggerTypeSectionLabel,
} from '@/client/lilka/features/console/triggerPresentation';
import { ConversationDebugger } from '@/client/lilka/features/conversation-debugger/ConversationDebugger';
import { useOptionalActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { HarnessMasterDetail } from '@/client/lilka/features/projects/harness/components/HarnessMasterDetail';
import { RemoteAdministrationPanel } from '@/client/lilka/features/projects/harness/sections/RemoteAdministrationPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { projectLineTaskPath, projectWorkConversationPath } from '@/client/lilka/lib/projectWorkspaceStorage';
import { trpc } from '@/client/lilka/service';
import type { TriggerResponse } from '@/server/lilka/triggers/inbound/dtos/trigger.dto';
import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';
import { TriggerPacksPanel } from './TriggerPacksPanel';
import styles from './TriggersView.module.css';

type WatchMode = 'file-edit' | 'folder-add-edit';

interface TriggerFormState {
  type: TriggerType | string;
  name: string;
  agencyId: string;
  targetType: 'agency' | 'agent' | 'conversation' | 'eval';
  evalAction: 'run_suite' | 'run_regression_suites' | 'consolidate_signals';
  evalSuiteSlug: string;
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
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');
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

  const filteredTriggers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return triggers.filter((trigger) => {
      if (statusFilter === 'active' && !trigger.isActive) return false;
      if (statusFilter === 'paused' && trigger.isActive) return false;
      if (!q) return true;
      const haystack = `${triggerDisplayName(trigger)} ${triggerTypeLabel(trigger.type)} ${triggerTargetLabel(trigger, triggerLookup)}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [search, statusFilter, triggerLookup, triggers]);

  const triggerGroups = useMemo(() => groupTriggersByType(filteredTriggers), [filteredTriggers]);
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

  const hasUnsavedChanges = useMemo(() => {
    if (isCreating) {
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
    if (!embedded && !selected && triggers[0]) setSelectedId(triggers[0].id);
  }, [embedded, initialTriggerId, isCreating, selected, triggers]);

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

  const guardedSelectTrigger = useCallback(
    (triggerId: string | null) => {
      const perform = () => {
        setSelectedId(triggerId);
        setIsCreating(false);
        setFormError(null);
      };
      if (hasUnsavedChanges) {
        pendingNavigationRef.current = perform;
        setShowUnsavedDialog(true);
        return;
      }
      perform();
    },
    [hasUnsavedChanges],
  );

  const guardedStartCreate = useCallback(() => {
    if (hasUnsavedChanges) {
      pendingNavigationRef.current = startCreate;
      setShowUnsavedDialog(true);
      return;
    }
    startCreate();
  }, [hasUnsavedChanges, startCreate]);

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

  const isSaving = createTrigger.isPending || updateTrigger.isPending;

  const topHeaderActions = useMemo(
    () => (
      <Inline align="center" gap={6}>
        <Button size="sm" variant="ghost" leftIcon={<Icon name="Refresh" size="sm" />} onClick={refreshTriggers}>
          {uiText('console.refresh.7ed81f')}
        </Button>
        <Button variant="primary" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={guardedStartCreate}>
          {uiText('console.new.trigger.caa770')}
        </Button>
      </Inline>
    ),
    [refreshTriggers, guardedStartCreate],
  );

  const listContent = triggersQuery.isLoading ? (
    <div style={{ padding: 10 }}>
      <InlineStatus icon="Refresh" compact>
        {uiText('console.loading.triggers.e9975e')}
      </InlineStatus>
    </div>
  ) : triggersQuery.isError ? (
    <EmptyState
      icon="X"
      title={uiText('console.could.not.load.triggers.36b72d')}
      description={triggersQuery.error?.message}
      density="fill"
      tone="error"
      actions={[{ label: uiText('components.try.again.04fc24'), variant: 'secondary', onClick: refreshTriggers }]}
    />
  ) : filteredTriggers.length === 0 ? (
    <EmptyState
      icon="Bolt"
      title={search || statusFilter !== 'all' ? 'Nenhum trigger encontrado' : uiText('console.no.triggers.94ae70')}
      description={
        search || statusFilter !== 'all'
          ? 'Ajuste a busca ou o filtro de status.'
          : uiText('console.create.a.trigger.to.start.agencies.when.files.change.613b68')
      }
      density="fill"
      actions={
        !search && statusFilter === 'all' ? [{ label: uiText('console.new.trigger.caa770'), variant: 'primary', onClick: guardedStartCreate }] : undefined
      }
    />
  ) : (
    <Stack gap={10}>
      <TriggerPacksPanel projectId={projectId} />
      {statusMessage ? (
        <InlineStatus tone="success" compact>
          {statusMessage}
        </InlineStatus>
      ) : null}
      {activeProject?.isError && !triggersQuery.isLoading ? (
        <InlineStatus tone="warning" compact>
          {uiText('console.agency.list.unavailable.5302f4')}
        </InlineStatus>
      ) : null}
      {triggerGroups.map((group) => (
        <Stack key={group.type} gap={4}>
          <Text as="div" size={10} weight={700} tone="muted" className={styles.groupLabel}>
            {triggerTypeSectionLabel(group.type)}
          </Text>
          {group.triggers.map((trigger) => {
            const active = trigger.id === selectedId && !isCreating;
            const incomplete = isTriggerIncomplete(trigger, triggerLookup);
            const targetLabel = triggerTargetLabel(trigger, triggerLookup);
            const pauseReason = getPauseReason(trigger, triggerLookup);
            const issues = getTriggerIssues(trigger, triggerLookup);
            const metaText = pauseReason || issues.find((issue) => issue.severity === 'error')?.message || targetLabel;

            return (
              <EditorialListItem
                key={trigger.id}
                active={active}
                title={triggerDisplayName(trigger)}
                meta={metaText}
                right={
                  <Inline gap={4} align="center">
                    {incomplete ? <Chip tone="err">{uiText('components.incomplete.94e6fb')}</Chip> : null}
                    <Chip tone={trigger.isActive ? 'ok' : 'default'}>
                      {trigger.isActive ? uiText('components.active.8263fd') : uiText('components.paused.7f7e6f')}
                    </Chip>
                  </Inline>
                }
                onClick={() => guardedSelectTrigger(trigger.id)}
              />
            );
          })}
        </Stack>
      ))}
    </Stack>
  );

  const detailContent =
    isCreating || selected ? (
      <div className={editorialStyles.flushDetailScroll}>
        <div className={editorialStyles.stack} style={{ maxWidth: 'var(--lk-content-max)', marginInline: 'auto' }}>
          {projectId ? <RemoteAdministrationPanel projectId={projectId} remoteProjectId={activeProject?.remoteId ?? null} /> : null}

          <EditorialPanel
            eyebrow={isCreating ? 'Novo Trigger' : triggerTypeLabel(form.type)}
            title={isCreating ? uiText('console.new.trigger.caa770') : selectedName || 'Trigger'}
            description={uiText('console.name.type.agency.and.trigger.condition.934507')}
            badge={
              <Chip tone={form.isActive ? 'ok' : 'default'}>{form.isActive ? uiText('components.active.8263fd') : uiText('components.paused.7f7e6f')}</Chip>
            }
            actions={
              <Button variant="primary" size="sm" leftIcon={<Icon name="Check" size="sm" />} onClick={handleSubmit} disabled={isSaving || cronInvalid}>
                {isSaving ? uiText('common.saving') : uiText('chat.save.93bf2d')}
              </Button>
            }
          >
            <div className={editorialStyles.grid2}>
              <FormField
                label={uiText('account.name.13030d')}
                aria-label={uiText('console.trigger.name.fec265')}
                value={form.name}
                placeholder={uiText('console.trigger.name.fec265')}
                helperText={isCreating ? uiText('console.if.left.blank.the.default.name.for.this.type.e2e583') : undefined}
                onChange={(event) => setFormValue(setForm, 'name', event.target.value)}
              />

              {isCreating || (selected && isEditableTriggerType(form.type)) ? (
                <FormSelect
                  label={uiText('console.type.6cc619')}
                  aria-label={uiText('console.trigger.type.e3a1db')}
                  value={form.type}
                  onChange={(event) => setFormValue(setForm, 'type', event.target.value)}
                >
                  <option value={TriggerType.FILE_WATCH}>{uiText('console.file.folder.b7a2a7')}</option>
                  <option value={TriggerType.CRON}>Cron</option>
                  <option value={TriggerType.IDLE}>{uiText('components.inactivity.924603')}</option>
                  <option value={TriggerType.AGENCY_TASK_COMPLETE}>{uiText('console.agency.task.de5a61')}</option>
                  <option value={TriggerType.RECORDING_COMPLETE}>{uiText('console.recording.finished.2968d0')}</option>
                  <option value={TriggerType.AGENT_RESPONSE_COMPLETE}>{uiText('console.agent.response.13f446')}</option>
                  <option value={TriggerType.EVAL_RUN_FAILED}>{uiText('evals.notification.runFailed')}</option>
                </FormSelect>
              ) : (
                <div className={styles.readonlyTypeBox}>
                  <Text as="span" size={11} tone="muted" weight={600}>
                    {uiText('console.type.6cc619')}
                  </Text>
                  <Inline gap={8} align="center">
                    <Chip tone="info">{triggerTypeLabel(form.type)}</Chip>
                    {isSystemEventTriggerType(form.type) ? (
                      <Text as="span" size={11} tone="muted">
                        {uiText('components.managed.by.system.55bfd9')}
                      </Text>
                    ) : null}
                  </Inline>
                </div>
              )}
            </div>

            <div className={editorialStyles.grid2}>
              {form.type === TriggerType.CRON ? (
                <>
                  <FormSelect
                    label={uiText('trigger.target.type')}
                    aria-label={uiText('trigger.target.type')}
                    value={form.targetType}
                    onChange={(event) => setFormValue(setForm, 'targetType', event.target.value as TriggerFormState['targetType'])}
                  >
                    <option value="agency">{uiText('trigger.target.agency')}</option>
                    <option value="agent">{uiText('trigger.target.agent')}</option>
                    <option value="conversation">{uiText('trigger.target.conversation')}</option>
                    <option value="eval">{uiText('triggers.target.eval')}</option>
                  </FormSelect>

                  {form.targetType === 'eval' ? (
                    <>
                      <FormSelect
                        label={uiText('triggers.target.evalAction')}
                        aria-label={uiText('triggers.target.evalAction')}
                        value={form.evalAction}
                        onChange={(event) => setFormValue(setForm, 'evalAction', event.target.value as TriggerFormState['evalAction'])}
                      >
                        <option value="run_suite">run_suite</option>
                        <option value="run_regression_suites">run_regression_suites</option>
                        <option value="consolidate_signals">consolidate_signals</option>
                      </FormSelect>
                      <FormField
                        label={uiText('triggers.target.evalSuiteSlug')}
                        aria-label={uiText('triggers.target.evalSuiteSlug')}
                        value={form.evalSuiteSlug}
                        placeholder="suite-slug"
                        onChange={(event) => setFormValue(setForm, 'evalSuiteSlug', event.target.value)}
                      />
                    </>
                  ) : null}

                  {form.targetType === 'agent' ? (
                    <FormSelect
                      label={uiText('trigger.target.agent')}
                      aria-label={uiText('trigger.target.agent')}
                      value={form.agentId}
                      onChange={(event) => setFormValue(setForm, 'agentId', event.target.value)}
                    >
                      <option value="">{uiText('components.select.bbca6d')}</option>
                      {agents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name}
                        </option>
                      ))}
                    </FormSelect>
                  ) : null}

                  {form.targetType === 'conversation' ? (
                    <>
                      <FormSelect
                        label={uiText('trigger.target.conversation')}
                        aria-label={uiText('trigger.target.conversation')}
                        value={form.conversationId}
                        onChange={(event) => setFormValue(setForm, 'conversationId', event.target.value)}
                      >
                        <option value="">{uiText('components.select.bbca6d')}</option>
                        {conversations.map((conversation) => (
                          <option key={conversation.id} value={conversation.id}>
                            {conversation.title || conversation.id}
                          </option>
                        ))}
                      </FormSelect>
                      <FormSelect
                        label={uiText('trigger.target.agent')}
                        aria-label={uiText('trigger.target.agent')}
                        value={form.agentId}
                        onChange={(event) => setFormValue(setForm, 'agentId', event.target.value)}
                      >
                        <option value="">{uiText('trigger.target.inheritAgent')}</option>
                        {agents.map((agent) => (
                          <option key={agent.id} value={agent.id}>
                            {agent.name}
                          </option>
                        ))}
                      </FormSelect>
                    </>
                  ) : null}
                </>
              ) : null}

              {form.type !== TriggerType.CRON || form.targetType === 'agency' ? (
                <FormSelect
                  label={uiText('console.agency.af7982', {
                    value0:
                      form.type === TriggerType.FILE_WATCH ||
                      form.type === TriggerType.RECORDING_COMPLETE ||
                      form.type === TriggerType.IDLE ||
                      form.type === TriggerType.AGENCY_TASK_COMPLETE
                        ? uiText('console.required.5d54e4')
                        : '',
                  })}
                  aria-label={uiText('console.agency.to.run.6ac74b')}
                  value={form.agencyId}
                  disabled={activeProject?.isEntitiesLoading || agencies.length === 0}
                  helperText={
                    form.type !== TriggerType.FILE_WATCH && form.type !== TriggerType.RECORDING_COMPLETE ? requiredAgencyFieldHint(form.type) : undefined
                  }
                  onChange={(event) => setFormValue(setForm, 'agencyId', event.target.value)}
                >
                  <option value="">{uiText('components.select.bbca6d')}</option>
                  {agencies.map((agency) => (
                    <option key={agency.id} value={agency.id}>
                      {agency.name}
                    </option>
                  ))}
                </FormSelect>
              ) : null}
            </div>

            {form.type === TriggerType.CRON && form.targetType === 'conversation' ? (
              <FormField
                label={uiText('trigger.target.resumePrompt')}
                aria-label={uiText('trigger.target.resumePrompt')}
                value={form.resumePrompt}
                onChange={(event) => setFormValue(setForm, 'resumePrompt', event.target.value)}
              />
            ) : null}

            <Toggle
              on={form.isActive}
              onChange={(checked) => setFormValue(setForm, 'isActive', checked)}
              label={form.isActive ? uiText('components.active.8263fd') : uiText('components.paused.7f7e6f')}
              helpText="Controla se este trigger dispara novas execuções automaticamente."
              ariaLabel={form.isActive ? uiText('console.pause.trigger.133572') : uiText('console.activate.trigger.7b13bf')}
            />

            <hr className={editorialStyles.divider} />

            {form.type === TriggerType.FILE_WATCH ? (
              <Grid gap={12}>
                <FormSelect
                  label={uiText('components.mode.0efb19')}
                  aria-label={uiText('components.watch.mode.fe80ed')}
                  value={form.watchMode}
                  onChange={(event) => setFormValue(setForm, 'watchMode', event.target.value as WatchMode)}
                >
                  <option value="file-edit">{uiText('console.file.edit.e7d111')}</option>
                  <option value="folder-add-edit">{uiText('console.folder.addition.or.edit.c61c3e')}</option>
                </FormSelect>
                <div className={editorialStyles.grid2}>
                  <FormField
                    label={
                      form.watchMode === 'file-edit'
                        ? uiText('console.monitored.file.or.folder.required.b79469')
                        : uiText('console.monitored.folder.required.809f4d')
                    }
                    aria-label={form.watchMode === 'file-edit' ? uiText('console.monitored.file.or.folder.b0dbf0') : uiText('components.watched.folder.cf1a41')}
                    value={form.folderPath}
                    placeholder={uiText('console.path.to.folder.82215c')}
                    onChange={(event) => setFormValue(setForm, 'folderPath', event.target.value)}
                  />
                  <FormField
                    label={uiText('components.regex.filter.84014a')}
                    aria-label={uiText('console.file.regex.filter.86c679')}
                    value={form.filePattern}
                    placeholder=".*\\.ts"
                    onChange={(event) => setFormValue(setForm, 'filePattern', event.target.value)}
                  />
                </div>
              </Grid>
            ) : null}

            {form.type === TriggerType.CRON ? (
              <Grid gap={10}>
                <CronScheduleField
                  expression={form.cronExpression}
                  timezone={form.timezone}
                  onExpressionChange={(expression) => setFormValue(setForm, 'cronExpression', expression)}
                  onTimezoneChange={(timezone) => setFormValue(setForm, 'timezone', timezone)}
                  invalid={cronInvalid}
                />
                {form.cronExpression.trim() ? (
                  <div>
                    <Chip tone={cronValidation.isLoading ? 'default' : cronValidation.data?.valid ? 'ok' : 'err'}>
                      {cronValidation.isLoading
                        ? uiText('components.validating.cron.a7ff25')
                        : cronValidation.data?.valid
                          ? uiText('console.valid.cron.8e1034')
                          : uiText('console.invalid.cron.8223b6')}
                    </Chip>
                  </div>
                ) : null}
              </Grid>
            ) : null}

            {form.type === TriggerType.IDLE ? (
              <FormField
                label={uiText('console.idle.time.required.336516')}
                aria-label={uiText('components.idle.time.3b6ec7')}
                value={form.idleDuration}
                placeholder="30m"
                helperText={uiText('components.format.30m.minutes.2h.hours.1d.days.a6c1bc')}
                onChange={(event) => setFormValue(setForm, 'idleDuration', event.target.value)}
              />
            ) : null}

            {form.type === TriggerType.AGENCY_TASK_COMPLETE ? (
              <FormSelect
                label={uiText('console.monitored.agency.required.146768')}
                aria-label={uiText('console.agency.whose.task.will.be.monitored.e49c00')}
                value={form.sourceAgencyId}
                disabled={activeProject?.isEntitiesLoading || agencies.length === 0}
                helperText={uiText('console.the.trigger.fires.whenever.any.task.of.this.agency.d76a22')}
                onChange={(event) => setFormValue(setForm, 'sourceAgencyId', event.target.value)}
              >
                <option value="">{uiText('components.select.bbca6d')}</option>
                {agencies.map((agency) => (
                  <option key={agency.id} value={agency.id}>
                    {agency.name}
                  </option>
                ))}
              </FormSelect>
            ) : null}

            {isEventTriggerType(form.type) && isSystemEventTriggerType(form.type) ? (
              <InlineStatus tone="info" compact>
                {uiText('console.this.trigger.fires.automatically.on.system.events.you.can.a76f72')}
              </InlineStatus>
            ) : null}

            {selected?.type === TriggerType.CRON && selected.scheduler ? (
              <div role="status" className={styles.schedulerBox}>
                <span>
                  {uiText('trigger.scheduler.next')}:{' '}
                  {!selected.isActive
                    ? uiText('components.paused.7f7e6f')
                    : selected.scheduler.registered && selected.scheduler.nextFireAt
                      ? `${new Date(selected.scheduler.nextFireAt).toLocaleString(undefined, { timeZone: selected.timezone || undefined })} (${selected.timezone || 'local'})`
                      : uiText('trigger.scheduler.unavailable')}
                </span>
                <span>
                  {uiText('trigger.scheduler.lastTask')}:{' '}
                  {selected.scheduler.lastAttemptAt
                    ? `${new Date(selected.scheduler.lastAttemptAt).toLocaleString()} · ${selected.scheduler.lastTaskStatus}`
                    : uiText('trigger.scheduler.noTask')}
                </span>
                <Inline gap={8} align="center" wrap>
                  {selected.scheduler.lastTaskId && selected.scheduler.lastTaskAgencyId ? (
                    <Link to={projectLineTaskPath(projectId, selected.scheduler.lastTaskAgencyId, selected.scheduler.lastTaskId)}>
                      {uiText('trigger.scheduler.openTask')}
                    </Link>
                  ) : null}
                  {selected.scheduler.lastTaskId && !selected.scheduler.lastTaskAgencyId ? (
                    <Button size="sm" onClick={() => setInspectedTaskId(selected.scheduler?.lastTaskId ?? null)}>
                      {uiText('trigger.scheduler.openTask')}
                    </Button>
                  ) : null}
                  {selected.scheduler.lastConversationId ? (
                    <Link to={projectWorkConversationPath(projectId, selected.scheduler.lastConversationId)}>{uiText('trigger.target.conversation')}</Link>
                  ) : null}
                </Inline>
                {inspectedTaskId ? (
                  <ConversationDebugger projectId={projectId} taskId={inspectedTaskId} compact onClose={() => setInspectedTaskId(null)} />
                ) : null}
                {selected.scheduler.lastErrorCode ? (
                  <InlineStatus tone="error" compact>
                    {selected.scheduler.lastErrorCode}
                  </InlineStatus>
                ) : null}
                <Text as="small" size={11} tone="muted">
                  {uiText('trigger.scheduler.coverage')}
                </Text>
              </div>
            ) : null}

            {selectedExecutionStatus ? (
              <InlineStatus tone={selectedPauseReason || selectedIssues.some((issue) => issue.severity === 'error') ? 'warning' : 'success'} compact>
                {selectedExecutionStatus}
              </InlineStatus>
            ) : null}

            {formError ? (
              <InlineStatus tone="error" compact>
                {formError}
              </InlineStatus>
            ) : null}
          </EditorialPanel>

          <EditorialPanel
            eyebrow="Visão geral"
            title={uiText('console.summary.ef8d51')}
            description={uiText('console.target.condition.and.execution.status.90735e')}
          >
            <div className={styles.summaryPanel}>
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
              <SummaryLine label={uiText('components.triggering.dd2324')} value={selected ? triggerDescription(selected) : triggerDescriptionFromForm(form)} />
              <SummaryLine label="Status" value={form.isActive ? uiText('components.active.8263fd') : uiText('components.paused.7f7e6f')} />
              {selectedPauseReason ? <SummaryLine label={uiText('console.execution.52a6ac')} value={selectedPauseReason} /> : null}
            </div>
          </EditorialPanel>

          {!isCreating && selected ? (
            <EditorialPanel
              eyebrow="Ação irreversível"
              title={uiText('console.delete.trigger.6ad03c')}
              description={uiText('console.this.action.cannot.be.undone.the.trigger.will.be.a585a2')}
              actions={
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<Icon name="Trash" size="sm" />}
                  disabled={deleteTrigger.isPending}
                  aria-label={uiText('console.delete.trigger.618528', { value0: selectedName })}
                  onClick={() => {
                    setDeleteError(null);
                    setStatusMessage(null);
                    setPendingDelete(selected);
                  }}
                  className={styles.dangerButton}
                >
                  {deleteTrigger.isPending ? uiText('components.deleting.8cd49b') : uiText('chat.delete.8e7c13')}
                </Button>
              }
              flush
            >
              {null}
            </EditorialPanel>
          ) : null}
        </div>
      </div>
    ) : (
      <EmptyState
        icon="Bolt"
        density="fill"
        title={uiText('components.choose.or.create.a.trigger.140de9')}
        description={uiText('console.the.editor.shows.the.agency.status.and.trigger.condition.e1a99f')}
        actions={[{ label: uiText('console.new.trigger.caa770'), variant: 'primary', onClick: guardedStartCreate }]}
      />
    );

  return (
    <section className={embedded ? `${styles.root} ${styles.embedded}` : styles.root} aria-label={uiText('components.agent.stack.triggers.f91d33')}>
      {!embedded ? (
        <TopBar icon="Bolt" title="Triggers" subtitle={uiText('console.triggers.for.files.schedules.and.system.events.882ad2')} right={topHeaderActions} />
      ) : null}
      {embedded && headerActionsTarget ? createPortal(topHeaderActions, headerActionsTarget) : null}

      <div className={styles.masterWrap}>
        <HarnessMasterDetail
          listTitle="Triggers"
          count={filteredTriggers.length}
          headerActions={
            <>
              <Button
                size="sm"
                variant="ghost"
                iconOnly
                onClick={refreshTriggers}
                aria-label={uiText('console.refresh.7ed81f')}
                title={uiText('console.refresh.7ed81f')}
              >
                <Icon name="Refresh" size="sm" />
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={guardedStartCreate}
                aria-label={uiText('console.new.trigger.caa770')}
                title={uiText('console.new.trigger.caa770')}
              >
                <Icon name="Plus" size="sm" /> {uiText('ui.new.b73f28')}
              </Button>
            </>
          }
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Buscar triggers..."
          searchAriaLabel="Buscar triggers"
          filterSlot={
            <FormSelect
              aria-label={uiText('triggers.filter.byStatusAria')}
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as 'all' | 'active' | 'paused')}
            >
              <option value="all">
                {uiText('common.allCountPrefix')}
                {triggers.length})
              </option>
              <option value="active">{uiText('components.active.8263fd')}</option>
              <option value="paused">{uiText('components.paused.7f7e6f')}</option>
            </FormSelect>
          }
          listAriaLabel={uiText('components.trigger.list.84ef3e')}
          listContent={listContent}
          detailContent={detailContent}
          hasSelection={Boolean(isCreating || selected)}
          selectedId={selectedId}
          onClearSelection={() => guardedSelectTrigger(null)}
          switcherOptions={filteredTriggers.map((trigger) => ({
            id: trigger.id,
            label: triggerDisplayName(trigger),
          }))}
          onSwitchSelection={(id) => guardedSelectTrigger(id)}
        />
      </div>

      {pendingDelete ? (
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
      ) : null}

      {showUnsavedDialog ? (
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
      ) : null}
    </section>
  );
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.summaryLine}>
      <span className={styles.summaryLabel}>{label}</span>
      <Text as="span" tone="default" className={styles.summaryValue}>
        {value}
      </Text>
    </div>
  );
}

function emptyForm(agencyId = ''): TriggerFormState {
  return {
    type: TriggerType.FILE_WATCH,
    name: '',
    agencyId,
    targetType: 'agency',
    evalAction: 'run_regression_suites',
    evalSuiteSlug: '',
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
    targetType: trigger.targetKind === 'eval' ? 'eval' : trigger.conversationId ? 'conversation' : trigger.agentId ? 'agent' : 'agency',
    evalAction: trigger.evalAction ?? 'run_regression_suites',
    evalSuiteSlug: trigger.evalSuiteSlug ?? '',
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
    if (form.targetType === 'eval') {
      return {
        ...base,
        agencyId: updating ? null : undefined,
        agentId: updating ? null : undefined,
        conversationId: updating ? null : undefined,
        targetKind: 'eval' as const,
        evalAction: form.evalAction,
        evalSuiteSlug: form.evalSuiteSlug.trim() || (updating ? null : undefined),
        folderPath: null,
        watchForAdditions: false,
        watchForModifications: false,
        filePattern: null,
        cronExpression,
        timezone: form.timezone.trim() || (updating ? null : undefined),
      };
    }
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

function missingTargetMessage(form: TriggerFormState): string | null {
  if (form.targetType === 'eval') return null;
  if (form.type === TriggerType.CRON) {
    const selectedTarget = form.targetType === 'agency' ? form.agencyId : form.targetType === 'agent' ? form.agentId : form.conversationId;
    return selectedTarget.trim() ? null : uiText('trigger.target.select');
  }
  if (form.type === TriggerType.FILE_WATCH || form.type === TriggerType.RECORDING_COMPLETE) {
    return form.agencyId.trim() ? null : uiText('console.select.the.agency.this.trigger.will.run.95bf38');
  }
  if (form.type === TriggerType.IDLE) {
    return form.agencyId.trim() ? null : uiText('console.select.the.agency.to.run.after.an.idle.period.a2b040');
  }
  if (form.type === TriggerType.AGENCY_TASK_COMPLETE) {
    return form.agencyId.trim() ? null : uiText('console.select.the.agency.to.run.66fb5e');
  }
  if (isEventTriggerType(form.type) && !form.agencyId.trim()) {
    return uiText('console.link.an.agency.or.agent.so.the.trigger.can.e4d30e');
  }
  return null;
}

function requiredFieldMessage(form: TriggerFormState): string {
  if (form.type === TriggerType.IDLE && !form.idleDuration.trim()) {
    return uiText('components.enter.the.idle.time.e.g.30m.2h.1d.c02177');
  }
  if (form.type === TriggerType.AGENCY_TASK_COMPLETE && !form.sourceAgencyId.trim()) {
    return uiText('console.select.the.monitored.agency.c8cfa8');
  }
  const targetError = missingTargetMessage(form);
  if (targetError) return targetError;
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
