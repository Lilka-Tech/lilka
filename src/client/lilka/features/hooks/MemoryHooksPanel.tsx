import { useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { DotAgentsMemoryHookDefinition, DotAgentsMemoryHookEvent, DotAgentsMemoryHooksFile } from '@/server/shared/dotagents/dotagents-memory.schema';

const EVENTS: DotAgentsMemoryHookEvent[] = ['SessionStart', 'PreToolUse', 'PreCompact', 'Compact', 'SessionReset', 'Stop'];
const ACTIONS: DotAgentsMemoryHookDefinition['action'][] = [
  'inject_hierarchy',
  'enforce_glob_read',
  'enforce_work_artifacts',
  'validate_env_drift',
  'clear_session_read_cache',
  'update_work_history',
  'run_agent_task',
];
const TIERS = ['default', 'system1', 'reasoning'] as const;

const controlStyle = {
  height: 28,
  borderRadius: 6,
  border: '1px solid var(--lk-divider)',
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  padding: '0 6px',
  fontSize: 12,
} as const;
const panelStyle = {
  border: '1px solid var(--lk-border)',
  borderRadius: 10,
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
} as const;
const headerCopyStyle = { flex: '1 1 240px', minWidth: 0 } as const;
const eventStyle = { display: 'flex', flexDirection: 'column', gap: 6 } as const;
const hookIdStyle = { minWidth: 140 } as const;
const actionStyle = { minWidth: 120 } as const;
const enabledStyle = { display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 } as const;
const newIdStyle = { ...controlStyle, flex: '1 1 160px' } as const;

/**
 * Visual editor for `.agents/hooks/memory.yaml`: lifecycle sections, action
 * toggles, model tiers for extraction/consolidation and per-scope persistence.
 */
export function MemoryHooksPanel({ projectId }: { projectId: string }) {
  const [scope, setScope] = useState<'project' | 'user'>('project');
  const [draft, setDraft] = useState<DotAgentsMemoryHooksFile | null>(null);
  const [newEvent, setNewEvent] = useState<DotAgentsMemoryHookEvent>('Stop');
  const [newId, setNewId] = useState('');
  const [newAction, setNewAction] = useState<DotAgentsMemoryHookDefinition['action']>('run_agent_task');
  const query = trpc.hookConfigurationRouter.readMemoryHooks.useQuery({ projectId });
  const write = trpc.hookConfigurationRouter.writeMemoryHooks.useMutation({
    onSuccess: () => void query.refetch(),
  });

  useEffect(() => {
    if (query.data) setDraft(structuredClone(query.data.file));
  }, [query.data]);

  const update = (event: DotAgentsMemoryHookEvent, index: number, patch: Partial<DotAgentsMemoryHookDefinition>) => {
    setDraft((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      const hooks = next.hooks[event] ?? [];
      hooks[index] = { ...hooks[index], ...patch };
      next.hooks[event] = hooks;
      return next;
    });
  };

  const remove = (event: DotAgentsMemoryHookEvent, index: number) => {
    setDraft((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      next.hooks[event] = (next.hooks[event] ?? []).filter((_, position) => position !== index);
      return next;
    });
  };

  const add = () => {
    const id = newId.trim();
    if (!id) return;
    setDraft((current) => {
      const base: DotAgentsMemoryHooksFile = current ?? { version: 1, hooks: {} };
      const next = structuredClone(base);
      next.hooks[newEvent] = [...(next.hooks[newEvent] ?? []), { id, action: newAction, enabled: true, async: false }];
      return next;
    });
    setNewId('');
  };

  return (
    <div style={panelStyle}>
      <Inline gap={10} align="center" wrap>
        <div style={headerCopyStyle}>
          <Text as="div" size={13} weight={700}>
            {uiText('memoryHooks.title')}
          </Text>
          <Text as="div" size={12} tone="muted">
            {uiText('memoryHooks.description')}
          </Text>
        </div>
        <select
          aria-label={uiText('memoryHooks.scope')}
          value={scope}
          onChange={(event) => setScope(event.target.value as 'project' | 'user')}
          style={controlStyle}
        >
          <option value="project">{uiText('memoryHooks.scope.project')}</option>
          <option value="user">{uiText('memoryHooks.scope.user')}</option>
        </select>
      </Inline>

      {query.isError && <InlineStatus tone="error">{uiText('memoryHooks.error')}</InlineStatus>}

      {draft &&
        EVENTS.map((event) => (
          <section key={event} style={eventStyle}>
            <Text as="div" size={12} weight={600}>
              {event}
            </Text>
            {(draft.hooks[event] ?? []).length === 0 && (
              <Text as="div" size={11} tone="muted">
                {uiText('memoryHooks.empty')}
              </Text>
            )}
            {(draft.hooks[event] ?? []).map((hook, index) => (
              <Inline key={`${event}:${hook.id}`} gap={8} align="center" wrap>
                <Text as="span" size={12} style={hookIdStyle}>
                  {hook.id}
                </Text>
                <Text as="span" size={11} tone="muted" style={actionStyle}>
                  {hook.action}
                </Text>
                <label style={enabledStyle}>
                  <input type="checkbox" checked={hook.enabled} onChange={(change) => update(event, index, { enabled: change.target.checked })} />
                  {uiText('memoryHooks.enabled')}
                </label>
                {hook.action === 'run_agent_task' && (
                  <select
                    aria-label={`${hook.id} model tier`}
                    value={hook.model_tier ?? 'default'}
                    onChange={(change) => {
                      // biome-ignore lint/style/useNamingConvention: portable DotAgents YAML key
                      const patch = { model_tier: change.target.value as (typeof TIERS)[number] };
                      update(event, index, patch);
                    }}
                    style={controlStyle}
                  >
                    {TIERS.map((tier) => (
                      <option key={tier} value={tier}>
                        {tier}
                      </option>
                    ))}
                  </select>
                )}
                <Button size="sm" variant="ghost" onClick={() => remove(event, index)}>
                  {uiText('common.remove')}
                </Button>
              </Inline>
            ))}
          </section>
        ))}

      <Inline gap={8} align="center" wrap>
        <select value={newEvent} onChange={(event) => setNewEvent(event.target.value as DotAgentsMemoryHookEvent)} style={controlStyle}>
          {EVENTS.map((event) => (
            <option key={event} value={event}>
              {event}
            </option>
          ))}
        </select>
        <select value={newAction} onChange={(event) => setNewAction(event.target.value as DotAgentsMemoryHookDefinition['action'])} style={controlStyle}>
          {ACTIONS.map((action) => (
            <option key={action} value={action}>
              {action}
            </option>
          ))}
        </select>
        <input
          aria-label={uiText('memoryHooks.id')}
          placeholder={uiText('memoryHooks.id')}
          value={newId}
          onChange={(event) => setNewId(event.target.value)}
          style={newIdStyle}
        />
        <Button size="sm" variant="default" onClick={add} disabled={!newId.trim()}>
          {uiText('memoryHooks.add')}
        </Button>
      </Inline>

      <Inline gap={8} align="center">
        <Button size="sm" variant="primary" disabled={!draft || write.isPending} onClick={() => draft && write.mutate({ projectId, scope, file: draft })}>
          {write.isPending ? uiText('memoryHooks.saving') : uiText('common.save')}
        </Button>
        {write.isSuccess && <InlineStatus compact>{uiText('memoryHooks.saved')}</InlineStatus>}
        {write.isError && <InlineStatus tone="error">{uiText('memoryHooks.error')}</InlineStatus>}
      </Inline>
    </div>
  );
}
