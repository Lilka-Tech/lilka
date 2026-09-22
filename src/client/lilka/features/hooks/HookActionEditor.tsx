import { useMemo, useState } from 'react';

export type HookActionKind = 'agent' | 'command' | 'script' | 'tool' | 'mcp' | 'retrieval' | 'transform';

export interface HookActionEditorItem {
  id: string;
  kind: HookActionKind;
  enabled: boolean;
  order: number;
  reference: string;
  input: string;
  failurePolicy: 'continue' | 'stop' | 'retry' | 'fallback';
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

export function HookActionEditor({ initial = emptyHookDraft(), diagnostics = {}, onChange }: { initial?: HookDraft; diagnostics?: Record<string, string>; onChange?: (draft: HookDraft) => void }) {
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
          id: `draft-${nextIndex}`,
          kind,
          enabled: true,
          order: nextIndex,
          reference: '',
          input: '',
          failurePolicy: 'stop',
        },
      ],
    });
  };

  return (
    <section aria-label="Hook and Action editor" style={{ display: 'grid', gap: 12, maxWidth: 880 }}>
      <h2>Lifecycle hook</h2>
      <label>Boundary<select aria-label="Hook boundary" value={draft.boundary} onChange={(event) => set('boundary', event.target.value as HookDraft['boundary'])}>{['run', 'turn', 'context', 'model', 'tool'].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Phase<select aria-label="Hook phase" value={draft.phase} onChange={(event) => set('phase', event.target.value as HookDraft['phase'])}>{['before', 'after', 'error', 'cancel'].map((value) => <option key={value}>{value}</option>)}</select></label>
      <label>Resolution<select aria-label="Hook resolution" value={draft.resolution} onChange={(event) => set('resolution', event.target.value as HookDraft['resolution'])}><option value="override">override</option><option value="compose">compose</option></select></label>
      <label><input aria-label="Hook enabled" type="checkbox" checked={draft.enabled} onChange={(event) => set('enabled', event.target.checked)} />Enabled</label>
      <label>Condition<textarea aria-label="Hook condition" value={draft.condition} onInput={(event) => set('condition', event.currentTarget.value)} /></label>
      {diagnostics.condition ? <p role="alert" data-field="condition">{diagnostics.condition}</p> : null}
      <div>
        <select aria-label="New Action kind" value={kind} onChange={(event) => setKind(event.target.value as HookActionKind)}>
          {['agent', 'command', 'script', 'tool', 'mcp', 'retrieval', 'transform'].map((value) => <option key={value}>{value}</option>)}
        </select>
        <button type="button" onClick={addAction}>Add Action</button>
      </div>
      <ol aria-label="Ordered Actions">
        {ordered.map((action) => {
          const index = draft.actions.findIndex((candidate) => candidate.id === action.id);
          const replace = (patch: Partial<HookActionEditorItem>) => update({ ...draft, actions: draft.actions.map((candidate, candidateIndex) => candidateIndex === index ? { ...candidate, ...patch } : candidate) });
          return (
            <li key={action.id} data-action-kind={action.kind}>
              <strong>{action.kind}</strong>
              <label>Order<input aria-label={`${action.id} order`} type="number" value={action.order} onChange={(event) => replace({ order: Number(event.target.value) })} /></label>
              <label>Reference<input aria-label={`${action.id} reference`} value={redactProtectedEditorValue(action.reference)} onInput={(event) => replace({ reference: event.currentTarget.value })} /></label>
              <label>Input<textarea aria-label={`${action.id} input`} value={redactProtectedEditorValue(action.input)} onInput={(event) => replace({ input: event.currentTarget.value })} /></label>
              <label>Failure<select aria-label={`${action.id} failure policy`} value={action.failurePolicy} onChange={(event) => replace({ failurePolicy: event.target.value as HookActionEditorItem['failurePolicy'] })}>{['continue', 'stop', 'retry', 'fallback'].map((value) => <option key={value}>{value}</option>)}</select></label>
              {diagnostics[`actions.${index}`] ? <p role="alert">{diagnostics[`actions.${index}`]}</p> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
