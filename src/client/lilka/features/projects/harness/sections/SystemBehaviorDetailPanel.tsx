import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { projectHarnessWorkshopPath } from '@/client/lilka/features/projects/projectWorkspaceStorage';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type BehaviorKey = 'context-compression' | 'conversation-title' | 'memory-extraction' | 'self-improvement' | 'streaming-status' | 'chronicle';

export function SystemBehaviorDetailPanel({ behaviorKey, fixedProjectId }: { behaviorKey: BehaviorKey; fixedProjectId?: string | null }) {
  const navigate = useNavigate();
  const utils = trpc.useUtils();
  const projectId = fixedProjectId ?? '';
  const query = trpc.systemBehaviorRouter.querySystemBehaviors.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const legacy = trpc.systemBehaviorRouter.queryCompressionPromptAlternatives.useQuery(
    { projectId },
    { enabled: Boolean(projectId) && behaviorKey === 'context-compression' },
  );
  const modelsQuery = trpc.modelRouter.queryModels.useQuery(undefined, { enabled: Boolean(projectId) });
  const behavior = query.data?.find((item) => item.key === behaviorKey);
  const [enabled, setEnabled] = useState(false);
  const [prompts, setPrompts] = useState<Record<string, string>>({});
  const [triggerCron, setTriggerCron] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const update = trpc.systemBehaviorRouter.updateSystemBehavior.useMutation();
  const restore = trpc.systemBehaviorRouter.restoreSystemBehavior.useMutation();
  const updateTrigger = trpc.systemBehaviorRouter.updateBehaviorTrigger.useMutation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing scope must clear drafts and messages even before new query data arrives.
  useEffect(() => {
    setMessage(null);
    setEnabled(behavior?.enabled ?? false);
    setPrompts(behavior?.prompts ?? {});
    setTriggerCron(behavior?.triggerCron ?? '');
  }, [behavior, projectId, behaviorKey]);
  if (!projectId) return <InlineStatus compact>{uiText('projects.select.a.project.in.harness.94a288')}</InlineStatus>;
  if (!behavior)
    return (
      <InlineStatus compact>{query.isError ? uiText('projects.failed.to.load.behavior.743617') : uiText('projects.loading.behavior.de2822')}</InlineStatus>
    );

  // Agency-backed behaviors (title, memory, self-improvement, chronicle) are executed by a real
  // seeded agency. The Behaviors hub only configures the trigger; structural edits happen in the
  // Workshop.
  if (behavior.kind === 'agency-backed') {
    const saveTrigger = async () => {
      try {
        await updateTrigger.mutateAsync({ behaviorKey, projectId, isActive: enabled, cronExpression: triggerCron.trim() ? triggerCron.trim() : null });
        await utils.systemBehaviorRouter.querySystemBehaviors.invalidate({ projectId });
        setMessage(uiText('projects.settings.saved.in.this.project.d2e134'));
      } catch (error) {
        setMessage(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
      }
    };
    const hasTrigger = behavior.configuredTriggerCount > 0;
    return (
      <section style={{ display: 'grid', gap: 12, maxWidth: 760 }}>
        <strong>{behavior.name}</strong>
        <p>{uiText('projects.this.behavior.is.managed.by.its.agency.configure.steps.bd3f68')}</p>
        {hasTrigger ? (
          <>
            <label>
              <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />{' '}
              {uiText('projects.enabled.in.this.project.fed7de')}
            </label>
            {behavior.triggerCron !== null && (
              <label>
                {uiText('conversation-debugger.schedule.a1b2c5')}
                <input
                  style={inputStyle}
                  placeholder="0 12 * * *"
                  value={triggerCron}
                  onChange={(event) => setTriggerCron(event.target.value)}
                  aria-label={uiText('conversation-debugger.schedule.a1b2c5')}
                />
              </label>
            )}
            {message && <InlineStatus compact>{message}</InlineStatus>}
            <div style={{ display: 'flex', gap: 8 }}>
              <Button size="sm" disabled={updateTrigger.isPending} onClick={() => void saveTrigger()}>
                {uiText('chat.save.93bf2d')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => navigate(projectHarnessWorkshopPath(projectId, 'agencies'))}>
                {uiText('projects.manage.this.project.s.agencies.133338')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p>{uiText('projects.if.it.is.not.in.the.project.yet.install.d35a56')}</p>
            <Button size="sm" onClick={() => navigate(projectHarnessWorkshopPath(projectId, 'agencies'))}>
              {uiText('projects.manage.this.project.s.agencies.133338')}
            </Button>
          </>
        )}
      </section>
    );
  }

  // Agent-less behaviors (context-compression, streaming-status) are configured as a "fake agent":
  // a system prompt, the task/input prompt they receive, and an optional model.
  const status = behaviorKey === 'streaming-status';
  const generated = prompts.mode === 'agent';
  const save = async (reset = false) => {
    try {
      if (reset) await restore.mutateAsync({ behaviorKey, projectId, expectedRevision: behavior.promptRevision ?? undefined });
      else await update.mutateAsync({ behaviorKey, projectId, enabled, prompts, expectedRevision: behavior.promptRevision ?? undefined });
      await utils.systemBehaviorRouter.querySystemBehaviors.invalidate({ projectId });
      setMessage(uiText('projects.settings.saved.in.this.project.d2e134'));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
    }
  };
  return (
    <section style={{ display: 'grid', gap: 16, maxWidth: 920 }}>
      <strong>
        {behavior.name} — {uiText('components.system.c00416')}
      </strong>
      <p>
        {status
          ? uiText('projects.choose.fixed.phrases.or.messages.written.by.an.auxiliary.9ee107')
          : uiText('projects.one.prompt.guides.history.compaction.context.preparation.and.tool.3facfb')}
      </p>
      <label>
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> {uiText('projects.enabled.in.this.project.fed7de')}
      </label>
      {status && (
        <label>
          {uiText('projects.activity.messages.41c9b8')}
          <select
            aria-label={uiText('projects.activity.message.mode.5bd722')}
            style={inputStyle}
            value={generated ? 'agent' : 'fixed'}
            onChange={(event) => setPrompts((current) => ({ ...current, mode: event.target.value }))}
          >
            <option value="fixed">{uiText('projects.fixed.messages.6a7800')}</option>
            <option value="agent">{uiText('projects.agent.generated.messages.8f1e09')}</option>
          </select>
        </label>
      )}
      {!status || generated ? (
        <>
          <label>
            {uiText('projects.fixed.agent.prompt.f985c6')}
            <textarea
              style={{ ...inputStyle, minHeight: 220, fontFamily: 'var(--lk-ff-mono)' }}
              value={prompts.systemPrompt ?? prompts.prompt ?? ''}
              onChange={(event) => setPrompts((current) => ({ ...current, systemPrompt: event.target.value }))}
            />
          </label>
          <label>
            {uiText('projects.task.prompt.a1b2c6')}
            <textarea
              style={{ ...inputStyle, minHeight: 120, fontFamily: 'var(--lk-ff-mono)' }}
              value={prompts.taskPrompt ?? ''}
              onChange={(event) => setPrompts((current) => ({ ...current, taskPrompt: event.target.value }))}
            />
          </label>
          {!status && Boolean(legacy.data?.alternatives.length) && (
            <div style={{ display: 'grid', gap: 8 }}>
              <small>
                {uiText('projects.during.migration.the.prompt.for.89f833')} {legacy.data?.selectedVariant ?? uiText('chat.conversation.64ad60')}{' '}
                {uiText('projects.was.selected.previous.variants.have.been.preserved.choose.an.bfc969')}
              </small>
              <label>
                {uiText('projects.recover.previous.variant.7e7992')}
                <select
                  aria-label={uiText('projects.restore.compression.variant.41e6df')}
                  style={inputStyle}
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
          <label>
            {uiText('projects.activity.messages.model.a1b2c3')}
            <select
              aria-label={uiText('projects.activity.messages.model.a1b2c3')}
              style={inputStyle}
              value={prompts.modelId ?? ''}
              onChange={(event) => setPrompts((current) => ({ ...current, modelId: event.target.value }))}
            >
              <option value="">{uiText('projects.select.a.model.a1b2c4')}</option>
              {((modelsQuery.data ?? []) as Array<{ id: string; name: string }>).map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name}
                </option>
              ))}
            </select>
          </label>
          <small>{uiText('projects.execution.context.is.attached.automatically.changes.take.effect.on.2c3d51')}</small>
        </>
      ) : (
        ['connecting', 'compacting', 'reasoning', 'toolCalling', 'generating'].map((key) => (
          <label key={key}>
            {
              {
                connecting: uiText('projects.connection.ef46fe'),
                compacting: uiText('conversation-debugger.compression.c17feb'),
                reasoning: uiText('components.reasoning.b25905'),
                toolCalling: uiText('projects.tools.tool.5f403b'),
                generating: uiText('components.response.40f5bf'),
              }[key]
            }{' '}
            {uiText('projects.one.phrase.per.line.3c2b08')}
            <textarea
              rows={3}
              style={inputStyle}
              value={prompts[key] ?? ''}
              onChange={(event) => setPrompts((current) => ({ ...current, [key]: event.target.value }))}
            />
          </label>
        ))
      )}
      {message && <InlineStatus compact>{message}</InlineStatus>}
      <div style={{ display: 'flex', gap: 8 }}>
        <Button size="sm" disabled={update.isPending || restore.isPending} onClick={() => void save()}>
          {uiText('chat.save.93bf2d')}
        </Button>
        <Button size="sm" variant="ghost" disabled={update.isPending || restore.isPending} onClick={() => void save(true)}>
          {uiText('projects.restore.default.93248f')}
        </Button>
      </div>
    </section>
  );
}
