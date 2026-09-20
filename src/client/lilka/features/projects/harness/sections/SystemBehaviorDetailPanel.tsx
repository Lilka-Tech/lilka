import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { CronScheduleField } from '@/client/lilka/components/molecules/CronScheduleField';
import { inputStyle, textareaStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import {
  ActivityMessagePhrasesField,
  STREAMING_STATUS_PHRASE_KEYS,
  STREAMING_STATUS_PHRASE_LABELS,
} from '@/client/lilka/features/projects/harness/sections/ActivityMessagePhrasesField';
import { BehaviorAgencyRunningIndicator } from '@/client/lilka/features/projects/harness/sections/BehaviorAgencyRunningIndicator';
import { BehaviorAgentCard, BehaviorField } from '@/client/lilka/features/projects/harness/sections/BehaviorAgentCard';
import {
  BehaviorExecutorSection,
  behaviorExecutorPromptFields,
  isBehaviorExecutorConfigured,
} from '@/client/lilka/features/projects/harness/sections/BehaviorExecutorPicker';
import { BehaviorHooksSection } from '@/client/lilka/features/projects/harness/sections/BehaviorHooksSection';
import { EngineDenylistBehaviorPanel } from '@/client/lilka/features/projects/harness/sections/EngineDenylistBehaviorPanel';
import { RuntimeContextBehaviorPanel } from '@/client/lilka/features/projects/harness/sections/RuntimeContextBehaviorPanel';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { isRuntimeContextBehaviorKey, type RuntimeContextBehaviorKey } from '@/server/shared/types/runtime-context-behavior';

type BehaviorKey =
  | RuntimeContextBehaviorKey
  | 'engine-denylist'
  | 'context-compression'
  | 'conversation-title'
  | 'memory-extraction'
  | 'self-improvement'
  | 'streaming-status'
  | 'chronicle';
type BehaviorStep = { id: string; name: string; description: string; maxRetries: number; curationStage: string | null };
type FormSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const AUTO_SAVE_DELAY_MS = 800;

/** Agency behaviors that persist schedule through a backing cron trigger in Triggers. */
function behaviorUsesHarnessSchedule(behaviorKey: BehaviorKey): boolean {
  return behaviorKey === 'self-improvement';
}

const workflowHintStyle: CSSProperties = {
  margin: '4px 0 0',
  fontSize: 11,
  lineHeight: 1.45,
  color: 'var(--lk-fg-3)',
  maxWidth: '65ch',
};

const stepCardStyle: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  padding: 12,
  display: 'flex',
  gap: 12,
  alignItems: 'flex-start',
};

const stepNumberStyle: CSSProperties = {
  width: 28,
  height: 28,
  borderRadius: 999,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--lk-accent)',
  background: 'color-mix(in oklab, var(--lk-accent) 16%, var(--lk-bg-2))',
  border: '1px solid color-mix(in oklab, var(--lk-accent) 28%, var(--lk-border))',
};

const stepBodyStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'grid',
  gap: 6,
};

const activityModeToggleGroupStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 8,
  padding: 4,
  borderRadius: 8,
  border: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
};

function supportsProjectEnable(behaviorKey: BehaviorKey): boolean {
  return behaviorKey !== 'context-compression' && behaviorKey !== 'streaming-status';
}

export function SystemBehaviorDetailPanel({
  behaviorKey,
  fixedProjectId,
  headerActionsTarget = null,
}: {
  behaviorKey: BehaviorKey;
  fixedProjectId?: string | null;
  headerActionsTarget?: HTMLElement | null;
}) {
  const utils = trpc.useUtils();
  const projectId = fixedProjectId ?? '';
  const query = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const legacy = trpc.systemBehaviorRouter.queryCompressionPromptAlternatives.useQuery(
    { projectId },
    { enabled: Boolean(projectId) && behaviorKey === 'context-compression' },
  );
  const behavior = query.data?.find((item) => item.key === behaviorKey);
  const [enabled, setEnabled] = useState(false);
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const [triggerCron, setTriggerCron] = useState('');
  const [triggerTimezone, setTriggerTimezone] = useState('');
  const [sharedPrompt, setSharedPrompt] = useState('');
  const [steps, setSteps] = useState<BehaviorStep[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushSaveRef = useRef<() => void>(() => undefined);

  const update = trpc.systemBehaviorRouter.updateSystemBehavior.useMutation();
  const restore = trpc.systemBehaviorRouter.restoreSystemBehavior.useMutation();
  const updateTrigger = trpc.systemBehaviorRouter.updateBehaviorTrigger.useMutation();
  const updateSharedPrompt = trpc.systemBehaviorRouter.updateBehaviorSharedPrompt.useMutation();
  const updateSteps = trpc.systemBehaviorRouter.updateBehaviorSteps.useMutation();

  // biome-ignore lint/correctness/useExhaustiveDependencies: changing scope must clear drafts before new query data arrives.
  useEffect(() => {
    setSaveError(null);
    setEnabled(behavior?.enabled ?? false);
    setPrompts(behavior?.prompts ?? {});
    setTriggerCron(behavior?.triggerCron ?? '');
    setTriggerTimezone(behavior?.triggerTimezone ?? '');
    setSharedPrompt(behavior?.sharedPrompt ?? '');
    setSteps((behavior?.steps ?? []) as BehaviorStep[]);
  }, [behavior, projectId, behaviorKey]);

  const isAgencyBacked = behavior?.kind === 'agency-backed';
  const isAgentlessDirty = Boolean(
    behavior &&
      !isAgencyBacked &&
      ((supportsProjectEnable(behaviorKey) && enabled !== behavior.enabled) || JSON.stringify(prompts) !== JSON.stringify(behavior.prompts ?? {})),
  );
  const scheduleDirty = behaviorUsesHarnessSchedule(behaviorKey)
    ? triggerCron !== (behavior?.triggerCron ?? '') || triggerTimezone !== (behavior?.triggerTimezone ?? '')
    : false;
  const executorDirty = behavior
    ? JSON.stringify(behaviorExecutorPromptFields(prompts)) !== JSON.stringify(behaviorExecutorPromptFields(behavior.prompts ?? {}))
    : false;
  const isAgencyDirty = Boolean(
    behavior &&
      isAgencyBacked &&
      (enabled !== behavior.enabled ||
        sharedPrompt !== (behavior.sharedPrompt ?? '') ||
        scheduleDirty ||
        executorDirty ||
        JSON.stringify(steps) !== JSON.stringify(behavior.steps ?? [])),
  );
  const isDirty = isAgencyBacked ? isAgencyDirty : isAgentlessDirty;
  const isSaving = update.isPending || restore.isPending || updateTrigger.isPending || updateSharedPrompt.isPending || updateSteps.isPending;

  // Agent-generated activity messages must have a concrete executor before
  // saving: an LLM model or an ACP agent. Scoped to the streaming-status "agent"
  // mode — fixed mode has no executor, and agency-backed behaviors run via their
  // own seeded agent so they are not blocked here.
  const isStreamingStatus = behaviorKey === 'streaming-status';
  const executorRequired = Boolean(behavior) && enabled && isStreamingStatus && prompts.mode !== 'fixed';
  const executorConfigured = isBehaviorExecutorConfigured(prompts);
  const executorInvalid = executorRequired && !executorConfigured;

  const saveStatus: FormSaveStatus = isSaving ? 'saving' : saveError || executorInvalid ? 'error' : isDirty ? 'dirty' : lastSavedAt != null ? 'saved' : 'idle';

  const saveLabel =
    saveStatus === 'saving'
      ? uiText('common.saving')
      : saveStatus === 'dirty'
        ? uiText('console.save.changes.3bbd53')
        : saveStatus === 'error'
          ? uiText('console.try.saving.8df12b')
          : uiText('components.saved.d569ac');

  const invalidate = useCallback(() => utils.systemBehaviorRouter.querySystemBehaviors.invalidate({ projectId }), [projectId, utils]);

  const flushAgencySave = useCallback(async () => {
    if (!behavior || !isAgencyBacked || !projectId) return;
    const scheduleMatches =
      !behaviorUsesHarnessSchedule(behaviorKey) || (triggerCron === (behavior.triggerCron ?? '') && triggerTimezone === (behavior.triggerTimezone ?? ''));
    const executorMatches = JSON.stringify(behaviorExecutorPromptFields(prompts)) === JSON.stringify(behaviorExecutorPromptFields(behavior.prompts ?? {}));
    if (
      enabled === behavior.enabled &&
      sharedPrompt === (behavior.sharedPrompt ?? '') &&
      scheduleMatches &&
      executorMatches &&
      JSON.stringify(steps) === JSON.stringify(behavior.steps ?? [])
    ) {
      return;
    }
    setSaveError(null);
    try {
      if (!executorMatches) {
        await update.mutateAsync({ behaviorKey, projectId, prompts: behaviorExecutorPromptFields(prompts) });
      }
      if (sharedPrompt.trim() && sharedPrompt !== (behavior.sharedPrompt ?? '')) {
        await updateSharedPrompt.mutateAsync({ behaviorKey, projectId, prompt: sharedPrompt });
      }
      if (steps.length && JSON.stringify(steps) !== JSON.stringify(behavior.steps ?? [])) {
        await updateSteps.mutateAsync({
          behaviorKey,
          projectId,
          steps: steps.map((step) => ({
            id: step.id.startsWith('new:') ? undefined : step.id,
            name: step.name,
            description: step.description,
            maxRetries: step.maxRetries,
          })),
        });
      }
      if (enabled !== behavior.enabled || scheduleDirty) {
        if (behaviorUsesHarnessSchedule(behaviorKey)) {
          await updateTrigger.mutateAsync({
            behaviorKey,
            projectId,
            isActive: enabled,
            cronExpression: triggerCron.trim() ? triggerCron.trim() : null,
            timezone: triggerTimezone.trim() ? triggerTimezone.trim() : null,
          });
        } else if (enabled !== behavior.enabled) {
          await update.mutateAsync({ behaviorKey, projectId, enabled });
        }
      }
      await invalidate();
      setLastSavedAt(Date.now());
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
    }
  }, [
    behavior,
    behaviorKey,
    enabled,
    invalidate,
    isAgencyBacked,
    projectId,
    prompts,
    sharedPrompt,
    steps,
    triggerCron,
    triggerTimezone,
    scheduleDirty,
    update,
    updateSharedPrompt,
    updateSteps,
    updateTrigger,
  ]);

  const flushAgentlessSave = useCallback(async () => {
    if (!behavior || isAgencyBacked || !projectId) return;
    if (enabled === behavior.enabled && JSON.stringify(prompts) === JSON.stringify(behavior.prompts ?? {})) return;
    setSaveError(null);
    try {
      await update.mutateAsync({
        behaviorKey,
        projectId,
        enabled: supportsProjectEnable(behaviorKey) ? enabled : behavior.enabled,
        prompts,
        expectedRevision: behavior.promptRevision ?? undefined,
      });
      await invalidate();
      setLastSavedAt(Date.now());
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
    }
  }, [behavior, behaviorKey, enabled, invalidate, isAgencyBacked, projectId, prompts, update]);

  const flushSave = useCallback(() => {
    if (executorInvalid) {
      setSaveError(uiText('projects.behavior.executor.required.a1c026'));
      return;
    }
    if (isAgencyBacked) void flushAgencySave();
    else void flushAgentlessSave();
  }, [executorInvalid, flushAgencySave, flushAgentlessSave, isAgencyBacked]);

  useEffect(() => {
    flushSaveRef.current = flushSave;
  }, [flushSave]);

  useEffect(() => {
    if (!isDirty || isSaving) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      flushSaveRef.current();
    }, AUTO_SAVE_DELAY_MS);
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [isDirty, isSaving]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      flushSaveRef.current();
    };
  }, []);

  const headerActions = useMemo(
    () => (
      <Button
        variant="ghost"
        size="sm"
        onClick={flushSave}
        disabled={executorInvalid || (saveStatus !== 'dirty' && saveStatus !== 'error')}
        style={{ height: 28, fontSize: 11 }}
      >
        <Icon name="Check" size="sm" />
        {executorInvalid ? uiText('projects.behavior.executor.required.a1c026') : saveLabel}
      </Button>
    ),
    [flushSave, saveLabel, saveStatus, executorInvalid],
  );

  if (!projectId) return <InlineStatus compact>{uiText('projects.select.a.project.in.harness.94a288')}</InlineStatus>;
  if (!behavior)
    return (
      <InlineStatus compact>{query.isError ? uiText('projects.failed.to.load.behavior.743617') : uiText('projects.loading.behavior.de2822')}</InlineStatus>
    );

  const restoreDefaults = async () => {
    setSaveError(null);
    try {
      await restore.mutateAsync({ behaviorKey, projectId, expectedRevision: behavior.promptRevision ?? undefined });
      await invalidate();
      setLastSavedAt(Date.now());
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
    }
  };

  if (isAgencyBacked) {
    const move = (index: number, delta: number) => {
      setSteps((current) => {
        const next = [...current];
        const target = index + delta;
        if (target < 0 || target >= next.length) return current;
        [next[index], next[target]] = [next[target], next[index]];
        return next;
      });
    };
    return (
      <section style={{ display: 'grid', gap: 16, maxWidth: 920 }}>
        {headerActionsTarget ? createPortal(headerActions, headerActionsTarget) : null}
        {behaviorKey === 'memory-extraction' ? (
          <BehaviorAgencyRunningIndicator agencyId={behavior.ownedAgencyId} label={uiText('projects.memory.extraction.running.label.a1c038')} />
        ) : null}
        <BehaviorAgentCard
          name={behavior.name}
          description={behavior.description || uiText('projects.this.behavior.runs.as.an.agency.edit.its.steps.a1b2c7')}
          showEnable
          enabled={enabled}
          onEnabledChange={setEnabled}
          enableDisabled={isSaving}
        >
          <BehaviorField label={uiText('projects.shared.system.prompt.a1b2c8')}>
            <textarea
              aria-label={uiText('projects.shared.system.prompt.a1b2c8')}
              style={{ ...textareaStyle, minHeight: 180, fontFamily: 'var(--lk-ff-mono)' }}
              value={sharedPrompt}
              onChange={(event) => setSharedPrompt(event.target.value)}
            />
          </BehaviorField>
          <BehaviorExecutorSection projectId={projectId} prompts={prompts} onChange={setPrompts} />
          {behaviorKey !== 'conversation-title' && behaviorKey !== 'self-improvement' ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <div>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg-2)' }}>{uiText('components.workflow.f7cf4e')}</span>
                <p style={workflowHintStyle}>{uiText('projects.workflow.steps.run.in.order.a1b2d2')}</p>
              </div>
              {steps.map((step, index) => (
                <div role="group" key={step.id} style={stepCardStyle} aria-label={uiText('projects.workflow.step.number.a1b2d3', { value0: index + 1 })}>
                  <div style={stepNumberStyle} aria-hidden="true">
                    {index + 1}
                  </div>
                  <div style={stepBodyStyle}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        aria-label={uiText('components.step.name.a1b2c9')}
                        style={{ ...inputStyle, flex: 1 }}
                        value={step.name}
                        onChange={(event) => setSteps((current) => current.map((item, i) => (i === index ? { ...item, name: event.target.value } : item)))}
                      />
                      {step.curationStage && <span style={{ fontSize: 10, color: 'var(--lk-fg-3)' }}>{step.curationStage}</span>}
                      <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => move(index, -1)} aria-label={uiText('components.move.up.a1b2ca')}>
                        ↑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={index === steps.length - 1}
                        onClick={() => move(index, 1)}
                        aria-label={uiText('components.move.down.a1b2cb')}
                      >
                        ↓
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={steps.length <= 1}
                        onClick={() => setSteps((current) => current.filter((_, i) => i !== index))}
                        aria-label={uiText('components.delete.ee4f5a')}
                      >
                        ✕
                      </Button>
                    </div>
                    <textarea
                      aria-label={uiText('components.step.description.a1b2cc')}
                      style={textareaStyle}
                      value={step.description}
                      onChange={(event) => setSteps((current) => current.map((item, i) => (i === index ? { ...item, description: event.target.value } : item)))}
                    />
                  </div>
                </div>
              ))}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setSteps((current) => [
                    ...current,
                    { id: `new:${crypto.randomUUID()}`, name: uiText('projects.new.step.a1b2cd'), description: '', maxRetries: 1, curationStage: null },
                  ])
                }
              >
                {uiText('projects.add.step.a1b2ce')}
              </Button>
            </div>
          ) : behaviorKey === 'self-improvement' ? (
            <p style={workflowHintStyle}>{uiText('projects.behavior.hooks.batch.pipeline.a1c015')}</p>
          ) : behaviorKey === 'conversation-title' ? (
            <p style={workflowHintStyle}>{uiText('projects.conversation.title.help.a1c016')}</p>
          ) : null}
          {behaviorUsesHarnessSchedule(behaviorKey) ? (
            <BehaviorField label={uiText('conversation-debugger.schedule.a1b2c5')}>
              <CronScheduleField
                expression={triggerCron}
                timezone={triggerTimezone}
                onExpressionChange={setTriggerCron}
                onTimezoneChange={setTriggerTimezone}
              />
            </BehaviorField>
          ) : null}
          {saveError ? (
            <InlineStatus tone="error" compact role="alert">
              {saveError}
            </InlineStatus>
          ) : null}
        </BehaviorAgentCard>
        {behaviorKey === 'memory-extraction' || behaviorKey === 'self-improvement' || behaviorKey === 'chronicle' ? (
          <BehaviorHooksSection projectId={projectId} behaviorKey={behaviorKey} />
        ) : null}
      </section>
    );
  }

  if (behaviorKey === 'engine-denylist') {
    return (
      <section style={{ display: 'grid', gap: 16, maxWidth: 920 }}>
        {headerActionsTarget ? createPortal(headerActions, headerActionsTarget) : null}
        <BehaviorAgentCard
          name={behavior.name}
          description={behavior.description}
          showEnable={supportsProjectEnable(behaviorKey)}
          enabled={enabled}
          onEnabledChange={setEnabled}
          enableDisabled={isSaving}
          footer={
            <Button size="sm" variant="ghost" disabled={isSaving} onClick={() => void restoreDefaults()}>
              {uiText('projects.restore.default.93248f')}
            </Button>
          }
        >
          <EngineDenylistBehaviorPanel projectId={projectId} prompts={prompts} onChange={setPrompts} />
          {saveError ? (
            <InlineStatus tone="error" compact role="alert">
              {saveError}
            </InlineStatus>
          ) : null}
        </BehaviorAgentCard>
      </section>
    );
  }

  if (isRuntimeContextBehaviorKey(behaviorKey)) {
    return (
      <section style={{ display: 'grid', gap: 16, maxWidth: 920 }}>
        {headerActionsTarget ? createPortal(headerActions, headerActionsTarget) : null}
        <BehaviorAgentCard
          name={behavior.name}
          description={behavior.description}
          showEnable={supportsProjectEnable(behaviorKey)}
          enabled={enabled}
          onEnabledChange={setEnabled}
          enableDisabled={isSaving}
          footer={
            <Button size="sm" variant="ghost" disabled={isSaving} onClick={() => void restoreDefaults()}>
              {uiText('projects.restore.default.93248f')}
            </Button>
          }
        >
          <RuntimeContextBehaviorPanel behaviorKey={behaviorKey} projectId={projectId} prompts={prompts} onChange={setPrompts} />
          {saveError ? (
            <InlineStatus tone="error" compact role="alert">
              {saveError}
            </InlineStatus>
          ) : null}
        </BehaviorAgentCard>
      </section>
    );
  }

  const status = behaviorKey === 'streaming-status';
  const generated = prompts.mode !== 'fixed';

  const agentlessDescription =
    behavior.description ||
    (status
      ? uiText('projects.choose.fixed.phrases.or.messages.written.by.an.auxiliary.9ee107')
      : uiText('projects.one.prompt.guides.history.compaction.context.preparation.and.tool.3facfb'));

  return (
    <section style={{ display: 'grid', gap: 16, maxWidth: 920 }}>
      {headerActionsTarget ? createPortal(headerActions, headerActionsTarget) : null}
      <BehaviorAgentCard
        name={behavior.name}
        description={agentlessDescription}
        showEnable={supportsProjectEnable(behaviorKey)}
        enabled={enabled}
        onEnabledChange={setEnabled}
        enableDisabled={isSaving}
        footer={
          <Button size="sm" variant="ghost" disabled={isSaving} onClick={() => void restoreDefaults()}>
            {uiText('projects.restore.default.93248f')}
          </Button>
        }
      >
        {status && (
          <BehaviorField label={uiText('projects.activity.messages.41c9b8')}>
            <div role="radiogroup" aria-label={uiText('projects.activity.message.mode.5bd722')} style={activityModeToggleGroupStyle}>
              {(
                [
                  ['agent', uiText('projects.agent.generated.messages.8f1e09')],
                  ['fixed', uiText('projects.fixed.messages.6a7800')],
                ] as const
              ).map(([mode, label]) => {
                const active = (generated ? 'agent' : 'fixed') === mode;
                return (
                  <Button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    size="sm"
                    variant={active ? 'primary' : 'ghost'}
                    onClick={() => setPrompts((current) => ({ ...current, mode }))}
                    style={{
                      minHeight: 36,
                      justifyContent: 'center',
                      whiteSpace: 'normal',
                      textAlign: 'center',
                      lineHeight: 1.35,
                      color: active ? undefined : 'var(--lk-fg-3)',
                    }}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
          </BehaviorField>
        )}
        {!status || generated ? (
          <>
            <BehaviorField label={uiText('projects.fixed.agent.prompt.f985c6')}>
              <textarea
                style={{ ...textareaStyle, minHeight: 220, fontFamily: 'var(--lk-ff-mono)' }}
                value={prompts.systemPrompt ?? prompts.prompt ?? ''}
                onChange={(event) => setPrompts((current) => ({ ...current, systemPrompt: event.target.value }))}
              />
            </BehaviorField>
            <BehaviorField label={uiText('projects.task.prompt.a1b2c6')}>
              <textarea
                style={{ ...textareaStyle, minHeight: 120, fontFamily: 'var(--lk-ff-mono)' }}
                value={prompts.taskPrompt ?? ''}
                onChange={(event) => setPrompts((current) => ({ ...current, taskPrompt: event.target.value }))}
              />
            </BehaviorField>
            {!status && Boolean(legacy.data?.alternatives.length) && (
              <div style={{ display: 'grid', gap: 8 }}>
                <small>
                  {uiText('projects.during.migration.the.prompt.for.89f833')} {legacy.data?.selectedVariant ?? uiText('chat.conversation.64ad60')}{' '}
                  {uiText('projects.was.selected.previous.variants.have.been.preserved.choose.an.bfc969')}
                </small>
                <label>
                  {uiText('projects.recover.previous.variant.7e7992')}
                  <select
                    className="lk-select lk-control-compact"
                    aria-label={uiText('projects.restore.compression.variant.41e6df')}
                    value=""
                    onChange={(event) => {
                      const alternative = legacy.data?.alternatives.find((item) => item.key === event.target.value);
                      if (alternative) setPrompts((current) => ({ ...current, systemPrompt: alternative.prompt }));
                    }}
                  >
                    <option value="">{uiText('projects.select.a.variant.4e6749')}</option>
                    {legacy.data?.alternatives.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </>
        ) : (
          STREAMING_STATUS_PHRASE_KEYS.map((key) => (
            <ActivityMessagePhrasesField
              key={key}
              label={STREAMING_STATUS_PHRASE_LABELS[key]}
              value={prompts[key] ?? ''}
              onChange={(nextValue) => setPrompts((current) => ({ ...current, [key]: nextValue }))}
            />
          ))
        )}
        {/* Fixed activity messages are static presets — no executor/model applies. */}
        {status && !generated ? null : <BehaviorExecutorSection projectId={projectId} prompts={prompts} onChange={setPrompts} />}
        {saveError ? (
          <InlineStatus tone="error" compact role="alert">
            {saveError}
          </InlineStatus>
        ) : null}
      </BehaviorAgentCard>
    </section>
  );
}
