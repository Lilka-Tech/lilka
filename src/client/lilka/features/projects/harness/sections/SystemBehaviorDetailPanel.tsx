import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';

type BehaviorKey = 'context-compression' | 'conversation-title' | 'memory-extraction' | 'self-improvement' | 'streaming-status' | 'chronicle';
type BehaviorStep = { id: string; name: string; description: string; maxRetries: number; curationStage: string | null };

export function SystemBehaviorDetailPanel({ behaviorKey, fixedProjectId }: { behaviorKey: BehaviorKey; fixedProjectId?: string | null }) {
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
  const [triggerTimezone, setTriggerTimezone] = useState('');
  const [sharedPrompt, setSharedPrompt] = useState('');
  const [steps, setSteps] = useState<BehaviorStep[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const update = trpc.systemBehaviorRouter.updateSystemBehavior.useMutation();
  const restore = trpc.systemBehaviorRouter.restoreSystemBehavior.useMutation();
  const updateTrigger = trpc.systemBehaviorRouter.updateBehaviorTrigger.useMutation();
  const updateSharedPrompt = trpc.systemBehaviorRouter.updateBehaviorSharedPrompt.useMutation();
  const updateSteps = trpc.systemBehaviorRouter.updateBehaviorSteps.useMutation();
  // biome-ignore lint/correctness/useExhaustiveDependencies: changing scope must clear drafts and messages even before new query data arrives.
  useEffect(() => {
    setMessage(null);
    setEnabled(behavior?.enabled ?? false);
    setPrompts(behavior?.prompts ?? {});
    setTriggerCron(behavior?.triggerCron ?? '');
    setTriggerTimezone(behavior?.triggerTimezone ?? '');
    setSharedPrompt(behavior?.sharedPrompt ?? '');
    setSteps((behavior?.steps ?? []) as BehaviorStep[]);
  }, [behavior, projectId, behaviorKey]);
  if (!projectId) return <InlineStatus compact>{uiText('projects.select.a.project.in.harness.94a288')}</InlineStatus>;
  if (!behavior)
    return (
      <InlineStatus compact>{query.isError ? uiText('projects.failed.to.load.behavior.743617') : uiText('projects.loading.behavior.de2822')}</InlineStatus>
    );

  // Agency-backed behaviors (title, memory, self-improvement, chronicle) are edited in place: one
  // shared system prompt applied to every step, the ordered steps, and the trigger schedule. No
  // agent picker is shown — the behavior owns a single hidden agent.
  if (behavior.kind === 'agency-backed') {
    const invalidate = () => utils.systemBehaviorRouter.querySystemBehaviors.invalidate({ projectId });
    const saveAll = async () => {
      setMessage(null);
      try {
        if (sharedPrompt.trim()) await updateSharedPrompt.mutateAsync({ behaviorKey, projectId, prompt: sharedPrompt });
        if (steps.length)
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
        await updateTrigger.mutateAsync({
          behaviorKey,
          projectId,
          isActive: enabled,
          cronExpression: triggerCron.trim() ? triggerCron.trim() : null,
          timezone: triggerTimezone.trim() ? triggerTimezone.trim() : null,
        });
        await invalidate();
        setMessage(uiText('projects.settings.saved.in.this.project.d2e134'));
      } catch (error) {
        setMessage(error instanceof Error ? error.message : uiText('projects.failed.to.save.reload.before.trying.again.346870'));
      }
    };
    const move = (index: number, delta: number) => {
      setSteps((current) => {
        const next = [...current];
        const target = index + delta;
        if (target < 0 || target >= next.length) return current;
        [next[index], next[target]] = [next[target], next[index]];
        return next;
      });
    };
    const pending = updateSharedPrompt.isPending || updateSteps.isPending || updateTrigger.isPending;
    return (
      <section style={{ display: 'grid', gap: 16, maxWidth: 920 }}>
        <strong>{behavior.name}</strong>
        <p>{uiText('projects.this.behavior.runs.as.an.agency.edit.its.steps.a1b2c7')}</p>
        <label>
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> {uiText('projects.enabled.in.this.project.fed7de')}
        </label>
        <label>
          {uiText('projects.shared.system.prompt.a1b2c8')}
          <textarea
            aria-label={uiText('projects.shared.system.prompt.a1b2c8')}
            style={{ ...inputStyle, minHeight: 180, fontFamily: 'var(--lk-ff-mono)' }}
            value={sharedPrompt}
            onChange={(event) => setSharedPrompt(event.target.value)}
          />
        </label>
        <div style={{ display: 'grid', gap: 8 }}>
          <strong>{uiText('components.workflow.f7cf4e')}</strong>
          {steps.map((step, index) => (
            <div key={step.id} style={{ border: '1px solid var(--lk-border)', borderRadius: 8, padding: 12, display: 'grid', gap: 6 }}>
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
                style={{ ...inputStyle, minHeight: 90 }}
                value={step.description}
                onChange={(event) => setSteps((current) => current.map((item, i) => (i === index ? { ...item, description: event.target.value } : item)))}
              />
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
        <label>
          {uiText('projects.timezone.a1b2cf')}
          <input
            style={inputStyle}
            placeholder="America/Sao_Paulo"
            value={triggerTimezone}
            onChange={(event) => setTriggerTimezone(event.target.value)}
            aria-label={uiText('projects.timezone.a1b2cf')}
          />
        </label>
        {message && <InlineStatus compact>{message}</InlineStatus>}
        <div style={{ display: 'flex', gap: 8 }}>
          <Button size="sm" disabled={pending} onClick={() => void saveAll()}>
            {uiText('chat.save.93bf2d')}
          </Button>
        </div>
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
