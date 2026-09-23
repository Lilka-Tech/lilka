import { useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { AGENT_PROMPT_VARIABLES, resolveAgentPromptTemplate } from '@/server/shared/hooks/agent-prompt-template';

export type HookActionKind = 'agent' | 'command' | 'script' | 'tool' | 'mcp' | 'retrieval' | 'transform';

export interface HookActionEditorItem {
  id: string;
  kind: HookActionKind;
  enabled: boolean;
  order: number;
  reference: string;
  input: string;
  promptTemplate?: string;
  scriptArgs?: string;
  timeoutMs?: number;
  outputLimit?: number;
  failurePolicy: 'continue' | 'stop' | 'retry' | 'fallback';
  condition?: string;
  failurePolicyConfig?: Record<string, unknown>;
  config?: Record<string, unknown>;
}

export interface HookDraft {
  boundary: 'run' | 'turn' | 'context' | 'model' | 'tool';
  phase: 'before' | 'after' | 'error' | 'cancel';
  resolution: 'override' | 'compose';
  enabled: boolean;
  condition: string;
  actions: HookActionEditorItem[];
}

export const emptyHookDraft = (): HookDraft => ({
  boundary: 'run',
  phase: 'before',
  resolution: 'override',
  enabled: true,
  condition: '',
  actions: [],
});

export function orderHookActions(actions: HookActionEditorItem[]): HookActionEditorItem[] {
  return [...actions].sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
}

export function redactProtectedEditorValue(value: string): string {
  return /(secret|token|password|bearer)/i.test(value) ? '[REDACTED]' : value;
}

export function HookActionEditor({
  initial = emptyHookDraft(),
  diagnostics = {},
  onChange,
  agents = [],
  scripts = [],
}: {
  initial?: HookDraft;
  diagnostics?: Record<string, string>;
  onChange?: (draft: HookDraft) => void;
  agents?: Array<{ id: string; name: string; engine: string }>;
  scripts?: Array<{ id: string; name: string; permission: string; cwd: string }>;
}) {
  const [draft, setDraft] = useState(initial);
  const [kind, setKind] = useState<HookActionKind>('agent');
  const ordered = useMemo(() => orderHookActions(draft.actions), [draft.actions]);
  const update = (next: HookDraft) => {
    setDraft(next);
    onChange?.(next);
  };
  const set = <K extends keyof HookDraft>(key: K, value: HookDraft[K]) => update({ ...draft, [key]: value });

  const addAction = () => {
    const nextIndex = draft.actions.length + 1;
    update({
      ...draft,
      actions: [
        ...draft.actions,
        {
          id: crypto.randomUUID(),
          kind,
          enabled: true,
          order: nextIndex,
          reference: '',
          input: '',
          promptTemplate: '',
          scriptArgs: '[]',
          timeoutMs: 30_000,
          outputLimit: 10_000,
          failurePolicy: 'stop',
          condition: '',
        },
      ],
    });
  };

  return (
    <section aria-label={uiText('hooks.editor.label')} style={{ display: 'grid', gap: 12, maxWidth: 880 }}>
      <h2>{uiText('hooks.editor.title')}</h2>
      <label>
        {uiText('hooks.editor.boundary')}
        <select
          aria-label={uiText('hooks.editor.boundary')}
          value={draft.boundary}
          onChange={(event) => set('boundary', event.target.value as HookDraft['boundary'])}
        >
          {['run', 'turn', 'context', 'model', 'tool'].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <label>
        {uiText('hooks.editor.phase')}
        <select aria-label={uiText('hooks.editor.phase')} value={draft.phase} onChange={(event) => set('phase', event.target.value as HookDraft['phase'])}>
          {['before', 'after', 'error', 'cancel'].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <label>
        {uiText('hooks.editor.resolution')}
        <select
          aria-label={uiText('hooks.editor.resolution')}
          value={draft.resolution}
          onChange={(event) => set('resolution', event.target.value as HookDraft['resolution'])}
        >
          <option value="override">{uiText('hooks.editor.override')}</option>
          <option value="compose">{uiText('hooks.editor.compose')}</option>
        </select>
      </label>
      <label>
        <input aria-label={uiText('hooks.editor.enabled')} type="checkbox" checked={draft.enabled} onChange={(event) => set('enabled', event.target.checked)} />
        {uiText('hooks.editor.enabled')}
      </label>
      <label>
        {uiText('hooks.editor.condition')}
        <textarea aria-label={uiText('hooks.editor.condition')} value={draft.condition} onInput={(event) => set('condition', event.currentTarget.value)} />
      </label>
      {diagnostics.condition ? (
        <p role="alert" data-field="condition">
          {diagnostics.condition}
        </p>
      ) : null}
      <div>
        <select aria-label={uiText('hooks.editor.newActionKind')} value={kind} onChange={(event) => setKind(event.target.value as HookActionKind)}>
          {['agent', 'command', 'script', 'tool', 'mcp', 'retrieval', 'transform'].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <button type="button" onClick={addAction}>
          {uiText('hooks.editor.addAction')}
        </button>
      </div>
      <ol aria-label={uiText('hooks.editor.orderedActions')}>
        {ordered.map((action) => {
          const index = draft.actions.findIndex((candidate) => candidate.id === action.id);
          const replace = (patch: Partial<HookActionEditorItem>) =>
            update({
              ...draft,
              actions: draft.actions.map((candidate, candidateIndex) => (candidateIndex === index ? { ...candidate, ...patch } : candidate)),
            });
          return (
            <li key={action.id} data-action-kind={action.kind}>
              <strong>{action.kind}</strong>
              <label>
                <input
                  aria-label={`${action.id} enabled`}
                  type="checkbox"
                  checked={action.enabled}
                  onChange={(event) => replace({ enabled: event.target.checked })}
                />
                {uiText('hooks.editor.enabled')}
              </label>
              <label>
                {uiText('hooks.editor.condition')}
                <textarea
                  aria-label={`${action.id} condition`}
                  value={action.condition ?? ''}
                  onInput={(event) => replace({ condition: event.currentTarget.value })}
                />
              </label>
              <label>
                {uiText('hooks.editor.order')}
                <input
                  aria-label={`${action.id} order`}
                  type="number"
                  value={action.order}
                  onChange={(event) => replace({ order: Number(event.target.value) })}
                />
              </label>
              {action.kind === 'agent' ? (
                <>
                  <label>
                    {uiText('hooks.editor.agent')}
                    <select aria-label={`${action.id} agent`} value={action.reference} onChange={(event) => replace({ reference: event.target.value })}>
                      <option value="">{uiText('hooks.editor.selectAgent')}</option>
                      {agents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p>
                    {uiText('hooks.editor.engine')}: {agents.find((agent) => agent.id === action.reference)?.engine ?? '—'}
                  </p>
                  <label>
                    {uiText('hooks.editor.promptTemplate')}
                    <textarea
                      aria-label={`${action.id} prompt template`}
                      value={action.promptTemplate ?? action.input}
                      onInput={(event) => replace({ promptTemplate: event.currentTarget.value })}
                    />
                  </label>
                  <p>
                    {uiText('hooks.editor.variables')}: {AGENT_PROMPT_VARIABLES.map((variable) => `{{${variable}}}`).join(', ')}
                  </p>
                  <output aria-label={`${action.id} prompt preview`}>
                    {redactProtectedEditorValue(previewAgentPrompt(action.promptTemplate ?? action.input, draft.boundary, draft.phase))}
                  </output>
                </>
              ) : action.kind === 'script' ? (
                <>
                  <label>
                    {uiText('hooks.editor.script')}
                    <select aria-label={`${action.id} script`} value={action.reference} onChange={(event) => replace({ reference: event.target.value })}>
                      <option value="">{uiText('hooks.editor.selectScript')}</option>
                      {scripts.map((script) => (
                        <option key={script.id} value={script.id}>
                          {script.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {uiText('hooks.editor.args')}
                    <textarea
                      aria-label={`${action.id} args`}
                      value={action.scriptArgs ?? '[]'}
                      onInput={(event) => replace({ scriptArgs: event.currentTarget.value })}
                    />
                  </label>
                  <label>
                    {uiText('hooks.editor.timeout')}
                    <input
                      type="number"
                      aria-label={`${action.id} timeout`}
                      value={action.timeoutMs ?? 30_000}
                      onInput={(event) => replace({ timeoutMs: Number(event.currentTarget.value) })}
                    />
                  </label>
                  <label>
                    {uiText('hooks.editor.outputLimit')}
                    <input
                      type="number"
                      aria-label={`${action.id} output limit`}
                      value={action.outputLimit ?? 10_000}
                      onInput={(event) => replace({ outputLimit: Number(event.currentTarget.value) })}
                    />
                  </label>
                  <output aria-label={`${action.id} script preview`}>
                    {redactProtectedEditorValue(
                      `${scripts.find((script) => script.id === action.reference)?.cwd ?? '—'} · ${scripts.find((script) => script.id === action.reference)?.permission ?? '—'} · ${action.reference} ${action.scriptArgs ?? '[]'}`,
                    )}
                  </output>
                </>
              ) : (
                <>
                  <label>
                    {uiText('hooks.editor.reference')}
                    <input
                      aria-label={`${action.id} reference`}
                      value={redactProtectedEditorValue(action.reference)}
                      onInput={(event) => replace({ reference: event.currentTarget.value })}
                    />
                  </label>
                  <label>
                    {uiText('hooks.editor.input')}
                    <textarea
                      aria-label={`${action.id} input`}
                      value={redactProtectedEditorValue(action.input)}
                      onInput={(event) => replace({ input: event.currentTarget.value })}
                    />
                  </label>
                </>
              )}
              <label>
                {uiText('hooks.editor.failure')}
                <select
                  aria-label={`${action.id} failure policy`}
                  value={action.failurePolicy}
                  onChange={(event) => replace({ failurePolicy: event.target.value as HookActionEditorItem['failurePolicy'] })}
                >
                  {['continue', 'stop', 'retry', 'fallback'].map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              </label>
              {action.failurePolicy === 'retry' ? (
                <>
                  <label>
                    {uiText('hooks.editor.attempts')}
                    <input
                      type="number"
                      aria-label={`${action.id} attempts`}
                      value={Number(action.failurePolicyConfig?.maxAttempts ?? 2)}
                      onInput={(event) => replace({ failurePolicyConfig: { ...action.failurePolicyConfig, maxAttempts: Number(event.currentTarget.value) } })}
                    />
                  </label>
                  <label>
                    {uiText('hooks.editor.delay')}
                    <input
                      type="number"
                      aria-label={`${action.id} delay`}
                      value={Number(action.failurePolicyConfig?.delayMs ?? 0)}
                      onInput={(event) => replace({ failurePolicyConfig: { ...action.failurePolicyConfig, delayMs: Number(event.currentTarget.value) } })}
                    />
                  </label>
                </>
              ) : null}
              {action.failurePolicy === 'fallback' ? (
                <label>
                  {uiText('hooks.editor.fallback')}
                  <input
                    aria-label={`${action.id} fallback`}
                    value={String(action.failurePolicyConfig?.actionId ?? '')}
                    onInput={(event) => replace({ failurePolicyConfig: { ...action.failurePolicyConfig, actionId: event.currentTarget.value } })}
                  />
                </label>
              ) : null}
              {Object.entries(diagnostics)
                .filter(([path]) => path === `actions.${index}` || path.startsWith(`actions.${index}.`))
                .map(([path, message]) => (
                  <p key={path} role="alert" data-field={path}>
                    {message}
                  </p>
                ))}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function previewAgentPrompt(template: string, boundary: HookDraft['boundary'], phase: HookDraft['phase']): string {
  try {
    return resolveAgentPromptTemplate(template, { boundary, phase });
  } catch {
    return uiText('hooks.editor.invalidPrompt');
  }
}
