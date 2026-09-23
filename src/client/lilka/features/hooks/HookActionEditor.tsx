import { useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { AGENT_PROMPT_VARIABLES, resolveAgentPromptTemplate } from '@/server/shared/hooks/agent-prompt-template';

export type HookActionKind = 'agent' | 'command' | 'script' | 'tool' | 'mcp' | 'retrieval' | 'transform';
const ACTION_KIND_HELP: Record<HookActionKind, string> = {
  agent: 'Chamar outro Agent com um prompt',
  command: 'Executar um comando controlado',
  script: 'Executar um script de Skill registrado',
  tool: 'Chamar uma Tool autorizada',
  mcp: 'Chamar uma Tool MCP',
  retrieval: 'Buscar dados para o contexto',
  transform: 'Transformar o conteúdo do evento',
};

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

function createHookAction(kind: HookActionKind): HookActionEditorItem {
  return {
    id: crypto.randomUUID(),
    kind,
    enabled: true,
    order: 1,
    reference: '',
    input: '',
    promptTemplate: '',
    scriptArgs: '[]',
    timeoutMs: 30_000,
    outputLimit: 10_000,
    failurePolicy: 'stop',
    condition: '',
  };
}

export const emptyHookDraft = (): HookDraft => ({
  boundary: 'run',
  phase: 'before',
  resolution: 'compose',
  enabled: true,
  condition: '',
  actions: [createHookAction('agent')],
});

export function redactProtectedEditorValue(value: string): string {
  return /(secret|token|password|bearer)/i.test(value) ? '[REDACTED]' : value;
}

export function HookActionEditor({
  initial = emptyHookDraft(),
  diagnostics = {},
  onChange,
  agents = [],
  scripts = [],
  tools = [],
  mcps = [],
  lockedEvent,
}: {
  initial?: HookDraft;
  diagnostics?: Record<string, string>;
  onChange?: (draft: HookDraft) => void;
  agents?: Array<{ id: string; name: string; engine: string }>;
  scripts?: Array<{
    id: string;
    name: string;
    permission: string;
    cwd: string;
  }>;
  tools?: Array<{ id: string; name: string }>;
  mcps?: Array<{ id: string; name: string; tools: string[] }>;
  lockedEvent?: { boundary: HookDraft['boundary']; phase: HookDraft['phase'] };
}) {
  const [draft, setDraft] = useState<HookDraft>(() => (initial.actions.length ? initial : { ...initial, actions: [createHookAction('agent')] }));
  const update = (next: HookDraft) => {
    setDraft(next);
    onChange?.(next);
  };
  const set = <K extends keyof HookDraft>(key: K, value: HookDraft[K]) => update({ ...draft, [key]: value });

  const action = draft.actions[0];
  const setAction = (patch: Partial<HookActionEditorItem>) => update({ ...draft, actions: [{ ...action, ...patch }] });
  const changeKind = (kind: HookActionKind) => {
    if (kind === action.kind) return;
    update({ ...draft, actions: [{ ...createHookAction(kind), id: action.id, enabled: action.enabled, condition: action.condition }] });
  };

  return (
    <section className="lk-hook-editor" aria-label={uiText('hooks.editor.label')}>
      {!lockedEvent ? <h3>{uiText('hooks.editor.title')}</h3> : null}
      {!lockedEvent && (
        <label>
          {uiText('hooks.editor.boundary')}
          <select
            aria-label={uiText('hooks.editor.boundary')}
            value={draft.boundary}
            onChange={(event) => {
              const boundary = event.target.value as HookDraft['boundary'];
              update({
                ...draft,
                boundary,
                phase: boundary === 'context' && draft.phase === 'cancel' ? 'before' : draft.phase,
              });
            }}
          >
            {['run', 'turn', 'context', 'model', 'tool'].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      )}
      {!lockedEvent && (
        <label>
          {uiText('hooks.editor.phase')}
          <select aria-label={uiText('hooks.editor.phase')} value={draft.phase} onChange={(event) => set('phase', event.target.value as HookDraft['phase'])}>
            {(draft.boundary === 'context' ? ['before', 'after', 'error'] : ['before', 'after', 'error', 'cancel']).map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      )}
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
      <p className="lk-hook-editor__help">
        {draft.resolution === 'override'
          ? 'Neste mesmo evento e fase, esta regra toma o lugar da regra de substituição herdada. Agent vence Projeto; Projeto vence Usuário. Ações configuradas como “Adicionar” continuam funcionando.'
          : 'Executa estas ações além das regras existentes neste mesmo evento e fase. A ordem entre escopos é Usuário → Projeto → Agent.'}
      </p>
      <label>
        <input aria-label={uiText('hooks.editor.enabled')} type="checkbox" checked={draft.enabled} onChange={(event) => set('enabled', event.target.checked)} />
        {uiText('hooks.editor.enabled')}
      </label>
      <details className="lk-hook-editor__advanced">
        <summary>{uiText('hooks.editor.condition')} (opcional)</summary>
        <p className="lk-hook-editor__help">A regra vale sempre quando vazio. Para filtrar pelo evento, informe uma condição JSON.</p>
        <textarea aria-label={uiText('hooks.editor.condition')} value={draft.condition} onInput={(event) => set('condition', event.currentTarget.value)} />
      </details>
      {diagnostics.condition ? (
        <p role="alert" data-field="condition">
          {diagnostics.condition}
        </p>
      ) : null}
      <label>
        {uiText('hooks.editor.actionKind')}
        <select aria-label={uiText('hooks.editor.actionKind')} value={action.kind} onChange={(event) => changeKind(event.target.value as HookActionKind)}>
          {(['agent', 'command', 'script', 'tool', 'mcp', 'retrieval', 'transform'] as const).map((value) => (
            <option key={value} value={value}>
              {ACTION_KIND_HELP[value]}
            </option>
          ))}
        </select>
      </label>
      <ActionEditorRow
        action={action}
        index={0}
        diagnostics={diagnostics}
        agents={agents}
        scripts={scripts}
        tools={tools}
        mcps={mcps}
        boundary={draft.boundary}
        phase={draft.phase}
        onUpdate={setAction}
      />
    </section>
  );
}

function ActionEditorRow({
  action,
  index,
  diagnostics,
  agents,
  scripts,
  tools,
  mcps,
  boundary,
  phase,
  onUpdate,
}: {
  action: HookActionEditorItem;
  index: number;
  diagnostics: Record<string, string>;
  agents: Array<{ id: string; name: string; engine: string }>;
  scripts: Array<{ id: string; name: string; permission: string; cwd: string }>;
  tools: Array<{ id: string; name: string }>;
  mcps: Array<{ id: string; name: string; tools: string[] }>;
  boundary: HookDraft['boundary'];
  phase: HookDraft['phase'];
  onUpdate: (patch: Partial<HookActionEditorItem>) => void;
}) {
  return (
    <div className="lk-hook-editor__action" data-action-kind={action.kind}>
      <strong>{ACTION_KIND_HELP[action.kind]}</strong>
      <label>
        <input aria-label={`${action.id} enabled`} type="checkbox" checked={action.enabled} onChange={(event) => onUpdate({ enabled: event.target.checked })} />
        {uiText('hooks.editor.enabled')}
      </label>
      <label>
        {uiText('hooks.editor.condition')}
        <textarea
          aria-label={`${action.id} condition`}
          value={action.condition ?? ''}
          onInput={(event) => onUpdate({ condition: event.currentTarget.value })}
        />
      </label>
      <ActionKindFields action={action} agents={agents} scripts={scripts} tools={tools} mcps={mcps} boundary={boundary} phase={phase} onUpdate={onUpdate} />
      <label>
        {uiText('hooks.editor.failure')}
        <select
          aria-label={`${action.id} failure policy`}
          value={action.failurePolicy}
          onChange={(event) =>
            onUpdate({
              failurePolicy: event.target.value as HookActionEditorItem['failurePolicy'],
            })
          }
        >
          {['continue', 'stop', 'retry', 'fallback'].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      <FailurePolicyFields action={action} onUpdate={onUpdate} />
      {Object.entries(diagnostics)
        .filter(([path]) => path === `actions.${index}` || path.startsWith(`actions.${index}.`))
        .map(([path, message]) => (
          <p key={path} role="alert" data-field={path}>
            {message}
          </p>
        ))}
    </div>
  );
}

type ActionFieldsProps = {
  action: HookActionEditorItem;
  onUpdate: (patch: Partial<HookActionEditorItem>) => void;
};

function ActionKindFields({
  action,
  agents,
  scripts,
  tools,
  mcps,
  boundary,
  phase,
  onUpdate,
}: ActionFieldsProps & {
  agents: Array<{ id: string; name: string; engine: string }>;
  scripts: Array<{ id: string; name: string; permission: string; cwd: string }>;
  tools: Array<{ id: string; name: string }>;
  mcps: Array<{ id: string; name: string; tools: string[] }>;
  boundary: HookDraft['boundary'];
  phase: HookDraft['phase'];
}) {
  if (action.kind === 'agent') return <AgentActionFields action={action} agents={agents} boundary={boundary} phase={phase} onUpdate={onUpdate} />;
  if (action.kind === 'script') return <ScriptActionFields action={action} scripts={scripts} onUpdate={onUpdate} />;
  if (action.kind === 'tool')
    return (
      <>
        <label>
          Tool autorizada
          <select aria-label={`${action.id} reference`} value={action.reference} onChange={(event) => onUpdate({ reference: event.currentTarget.value })}>
            <option value="">Selecione uma Tool</option>
            {tools.map((tool) => (
              <option key={tool.id} value={tool.id}>
                {tool.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Entrada da Tool
          <textarea aria-label={`${action.id} input`} value={action.input} onInput={(event) => onUpdate({ input: event.currentTarget.value })} />
        </label>
        <p>A Tool ainda precisa estar autorizada para o Agent que executa este Hook.</p>
      </>
    );
  if (action.kind === 'mcp')
    return (
      <>
        <label>
          Servidor MCP
          <select
            aria-label={`${action.id} reference`}
            value={action.reference}
            onChange={(event) =>
              onUpdate({
                reference: event.currentTarget.value,
                config: { ...action.config, toolName: '' },
              })
            }
          >
            <option value="">Selecione um servidor</option>
            {mcps.map((mcp) => (
              <option key={mcp.id} value={mcp.id}>
                {mcp.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tool do servidor
          <select
            aria-label={`${action.id} mcp tool`}
            value={String(action.config?.toolName ?? '')}
            onChange={(event) =>
              onUpdate({
                config: {
                  ...action.config,
                  toolName: event.currentTarget.value,
                },
              })
            }
          >
            <option value="">Selecione uma Tool</option>
            {mcps
              .find((mcp) => mcp.id === action.reference)
              ?.tools.map((tool) => (
                <option key={tool} value={tool}>
                  {tool}
                </option>
              ))}
          </select>
        </label>
        <label>
          Entrada da Tool
          <textarea aria-label={`${action.id} input`} value={action.input} onInput={(event) => onUpdate({ input: event.currentTarget.value })} />
        </label>
        <p>O servidor e a Tool precisam estar autorizados para o Agent.</p>
      </>
    );
  return <GenericActionFields action={action} onUpdate={onUpdate} />;
}

function AgentActionFields({
  action,
  agents,
  boundary,
  phase,
  onUpdate,
}: ActionFieldsProps & {
  agents: Array<{ id: string; name: string; engine: string }>;
  boundary: HookDraft['boundary'];
  phase: HookDraft['phase'];
}) {
  return (
    <>
      <label>
        {uiText('hooks.editor.agent')}
        <select aria-label={`${action.id} agent`} value={action.reference} onChange={(event) => onUpdate({ reference: event.target.value })}>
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
          onInput={(event) => onUpdate({ promptTemplate: event.currentTarget.value })}
        />
      </label>
      <p>
        {uiText('hooks.editor.variables')}: {AGENT_PROMPT_VARIABLES.map((variable) => `{{${variable}}}`).join(', ')}
      </p>
      <output aria-label={`${action.id} prompt preview`}>
        {redactProtectedEditorValue(previewAgentPrompt(action.promptTemplate ?? action.input, boundary, phase))}
      </output>
    </>
  );
}

function ScriptActionFields({
  action,
  scripts,
  onUpdate,
}: ActionFieldsProps & {
  scripts: Array<{ id: string; name: string; permission: string; cwd: string }>;
}) {
  return (
    <>
      <label>
        {uiText('hooks.editor.script')}
        <select aria-label={`${action.id} script`} value={action.reference} onChange={(event) => onUpdate({ reference: event.target.value })}>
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
        <textarea aria-label={`${action.id} args`} value={action.scriptArgs ?? '[]'} onInput={(event) => onUpdate({ scriptArgs: event.currentTarget.value })} />
      </label>
      <label>
        {uiText('hooks.editor.timeout')}
        <input
          type="number"
          aria-label={`${action.id} timeout`}
          value={action.timeoutMs ?? 30_000}
          onInput={(event) => onUpdate({ timeoutMs: Number(event.currentTarget.value) })}
        />
      </label>
      <label>
        {uiText('hooks.editor.outputLimit')}
        <input
          type="number"
          aria-label={`${action.id} output limit`}
          value={action.outputLimit ?? 10_000}
          onInput={(event) => onUpdate({ outputLimit: Number(event.currentTarget.value) })}
        />
      </label>
      <output aria-label={`${action.id} script preview`}>
        {redactProtectedEditorValue(
          `${scripts.find((script) => script.id === action.reference)?.cwd ?? '—'} · ${scripts.find((script) => script.id === action.reference)?.permission ?? '—'} · ${action.reference} ${action.scriptArgs ?? '[]'}`,
        )}
      </output>
    </>
  );
}

function GenericActionFields({ action, onUpdate }: ActionFieldsProps) {
  return (
    <>
      <label>
        {uiText('hooks.editor.reference')}
        <input
          aria-label={`${action.id} reference`}
          value={redactProtectedEditorValue(action.reference)}
          onInput={(event) => onUpdate({ reference: event.currentTarget.value })}
        />
      </label>
      <label>
        {uiText('hooks.editor.input')}
        <textarea
          aria-label={`${action.id} input`}
          value={redactProtectedEditorValue(action.input)}
          onInput={(event) => onUpdate({ input: event.currentTarget.value })}
        />
      </label>
    </>
  );
}

function FailurePolicyFields({ action, onUpdate }: { action: HookActionEditorItem; onUpdate: (patch: Partial<HookActionEditorItem>) => void }) {
  return (
    <>
      {action.failurePolicy === 'retry' ? (
        <>
          <label>
            {uiText('hooks.editor.attempts')}
            <input
              type="number"
              aria-label={`${action.id} attempts`}
              value={Number(action.failurePolicyConfig?.maxAttempts ?? 2)}
              onInput={(event) =>
                onUpdate({
                  failurePolicyConfig: {
                    ...action.failurePolicyConfig,
                    maxAttempts: Number(event.currentTarget.value),
                  },
                })
              }
            />
          </label>
          <label>
            {uiText('hooks.editor.delay')}
            <input
              type="number"
              aria-label={`${action.id} delay`}
              value={Number(action.failurePolicyConfig?.delayMs ?? 0)}
              onInput={(event) =>
                onUpdate({
                  failurePolicyConfig: {
                    ...action.failurePolicyConfig,
                    delayMs: Number(event.currentTarget.value),
                  },
                })
              }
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
            onInput={(event) =>
              onUpdate({
                failurePolicyConfig: {
                  ...action.failurePolicyConfig,
                  actionId: event.currentTarget.value,
                },
              })
            }
          />
        </label>
      ) : null}
    </>
  );
}

function previewAgentPrompt(template: string, boundary: HookDraft['boundary'], phase: HookDraft['phase']): string {
  try {
    return resolveAgentPromptTemplate(template, { boundary, phase });
  } catch {
    return uiText('hooks.editor.invalidPrompt');
  }
}
