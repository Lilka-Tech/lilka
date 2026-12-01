import { useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import type { HookEventName } from '@/server/shared/hooks';
import { AGENT_PROMPT_VARIABLES, resolveAgentPromptTemplate } from '@/server/shared/hooks/agent-prompt-template';
import type { HookDecisionPrelude } from '@/server/shared/hooks/hook-decision-prelude.schema';
import { CONTEXT_COMPRESSION_CONTRACT_ID } from '@/server/shared/specialized-agents/context-compression.contract';
import { eventAcceptsEffects, type HookEffectGuide, isInertOutcome, resolveHookEffectGuide } from './hook-effect-guide';
import { actionsForEvent, HOOK_EVENTS, type HookActionChoice } from './hook-moments';

export type HookActionKind = 'agent' | 'agency' | 'command' | 'script' | 'tool' | 'mcp' | 'retrieval' | 'transform';
/**
 * Simplified creation choices. These are what the user picks when creating a Hook action.
 * "compression" is not a raw kind — it maps to a `transform` action referencing the native
 * `compression` behavior. Legacy kinds (command/tool/mcp/retrieval/generic transform) are not
 * offered here but remain editable when a saved rule already uses them.
 */
export type HookCreationChoice = 'agent' | 'agency' | 'script' | 'compression';
export const CREATION_CHOICES = ['agent', 'agency', 'script', 'compression'] as const;
const CREATION_CHOICE_KEY: Record<HookCreationChoice, string> = {
  agent: 'hooks.editor.kind.agent',
  agency: 'hooks.editor.kind.agency',
  script: 'hooks.editor.kind.script',
  compression: 'hooks.editor.kind.compression',
};
const ACTION_KIND_KEY: Record<HookActionKind, string> = {
  agent: 'hooks.editor.kind.agent',
  agency: 'hooks.editor.kind.agency',
  command: 'hooks.editor.kind.command',
  script: 'hooks.editor.kind.script',
  tool: 'hooks.editor.kind.tool',
  mcp: 'hooks.editor.kind.mcp',
  retrieval: 'hooks.editor.kind.retrieval',
  transform: 'hooks.editor.kind.transform',
};
/** Whether an action is the native context-compression behavior (transform → "compression"). */
export function isCompressionAction(action: Pick<HookActionEditorItem, 'kind' | 'reference'>): boolean {
  return action.kind === 'transform' && action.reference === 'compression';
}
/** The creation choice an existing action maps to, or null if it is a non-creatable legacy kind. */
function actionCreationChoice(action: HookActionEditorItem): HookCreationChoice | null {
  if (isCompressionAction(action)) return 'compression';
  if (action.kind === 'agent' || action.kind === 'agency' || action.kind === 'script') return action.kind;
  return null;
}
const choiceLabel = (choice: HookCreationChoice): string => uiText(CREATION_CHOICE_KEY[choice]);
const actionKindLabel = (kind: HookActionKind): string => uiText(ACTION_KIND_KEY[kind]);

/** Agent choice offered to Hook actions. `ioProfile` hints are read-only and optional. */
export interface HookAgentOption {
  id: string;
  name: string;
  engine: string;
  ioProfile?: { outputContract?: { id: string; version: number } };
}

export interface HookActionEditorItem {
  id: string;
  kind: HookActionKind;
  enabled: boolean;
  order: number;
  /** Joins this step with the previous one when the hook runs. */
  parallel?: boolean;
  reference: string;
  input: string;
  promptTemplate?: string;
  scriptArgs?: string;
  timeoutMs?: number;
  outputLimit?: number;
  /** For the agency kind: whether the Hook waits for the agency task terminal outcome. */
  awaitResult?: boolean;
  /** For agent/agency: which memory scope the delegated action sees. */
  memoryScope?: 'none' | 'user' | 'project' | 'both';
  engineSource?: 'agent' | 'conversation';
  /**
   * The simplified editor preserves the stored runtime policy, including retry/fallback configuration.
   */
  failurePolicy: 'stop' | 'continue' | 'retry' | 'fallback';
  condition?: string;
  failurePolicyConfig?: Record<string, unknown>;
  config?: Record<string, unknown>;
}

export interface HookDraft {
  event: HookEventName;
  resolution: 'override' | 'compose';
  enabled: boolean;
  condition: string;
  order?: number;
  decisionPrelude: HookDecisionPrelude | null;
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
    awaitResult: true,
    failurePolicy: 'stop',
    condition: '',
  };
}

/** Builds a fresh action for a simplified creation choice, seeding the compression reference. */
function createActionForChoice(choice: HookCreationChoice): HookActionEditorItem {
  if (choice === 'compression') return { ...createHookAction('transform'), reference: 'compression', config: {} };
  return createHookAction(choice);
}

export const emptyHookDraft = (): HookDraft => ({
  event: 'user_message_before',
  resolution: 'compose',
  enabled: true,
  condition: '',
  decisionPrelude: null,
  actions: [createHookAction('agent')],
});

export function redactProtectedEditorValue(value: string): string {
  return /(secret|token|password|bearer)/i.test(value) ? '[REDACTED]' : value;
}

/** A polished on/off switch replacing the bare checkbox for the Hook enabled state. */
function HookEnabledToggle({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <div className="lk-hook-editor__enable" data-enabled={checked}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={uiText('hooks.editor.enabled')}
        className="lk-hook-toggle"
        onClick={() => onChange(!checked)}
      >
        <span className="lk-hook-toggle__track" aria-hidden="true">
          <span className="lk-hook-toggle__thumb" />
        </span>
        <span className="lk-hook-toggle__label">{uiText('hooks.editor.enabled')}</span>
      </button>
    </div>
  );
}

export function HookActionEditor({
  initial = emptyHookDraft(),
  diagnostics = {},
  onChange,
  agents = [],
  agencies = [],
  scripts = [],
  tools = [],
  mcps = [],
  lockedEvent = false,
}: {
  initial?: HookDraft;
  diagnostics?: Record<string, string>;
  onChange?: (draft: HookDraft) => void;
  agents?: HookAgentOption[];
  agencies?: Array<{ id: string; name: string }>;
  scripts?: Array<{
    id: string;
    name: string;
    permission: string;
    cwd: string;
  }>;
  tools?: Array<{ id: string; name: string }>;
  mcps?: Array<{ id: string; name: string; tools: string[] }>;
  /** When true, the event is fixed by the surrounding scoped view and not selectable here. */
  lockedEvent?: boolean;
}) {
  const [draft, setDraft] = useState<HookDraft>(() => (initial.actions.length ? initial : { ...initial, actions: [createHookAction('agent')] }));
  // Creation choices offered for the current event.
  const choices: readonly HookActionChoice[] = actionsForEvent(draft.event);
  const update = (next: HookDraft) => {
    setDraft(next);
    onChange?.(next);
  };
  const set = <K extends keyof HookDraft>(key: K, value: HookDraft[K]) => update({ ...draft, [key]: value });

  const action = draft.actions[0];
  const setAction = (patch: Partial<HookActionEditorItem>) => update({ ...draft, actions: [{ ...action, ...patch }, ...draft.actions.slice(1)] });
  const changeChoice = (choice: HookCreationChoice) => {
    if (choice === actionCreationChoice(action)) return;
    update({ ...draft, actions: [{ ...createActionForChoice(choice), id: action.id }] });
  };
  const currentChoice = actionCreationChoice(action);

  return (
    <section className="lk-hook-editor" aria-label={uiText('hooks.editor.label')}>
      {!lockedEvent ? <h3>{uiText('hooks.editor.title')}</h3> : null}
      {!lockedEvent && (
        <label>
          {uiText('hooks.editor.event')}
          <select aria-label={uiText('hooks.editor.event')} value={draft.event} onChange={(event) => set('event', event.target.value as HookEventName)}>
            {HOOK_EVENTS.map((descriptor) => (
              <option key={descriptor.event} value={descriptor.event}>
                {uiText(descriptor.labelKey)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="lk-hook-editor__row">
        <HookEnabledToggle checked={draft.enabled} onChange={(next) => set('enabled', next)} />
        <label className="lk-hook-editor__resolution">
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
      </div>
      <p className="lk-hook-editor__help">
        {draft.resolution === 'override'
          ? 'Neste mesmo evento, esta regra toma o lugar da regra de substituição herdada. Agent vence Projeto; Projeto vence Usuário. Ações configuradas como “Adicionar” continuam funcionando.'
          : 'Executa esta ação além das regras existentes neste mesmo evento. A ordem entre escopos é Usuário → Projeto → Agent.'}
      </p>
      <label>
        {uiText('hooks.editor.condition')}
        <textarea
          aria-label={uiText('hooks.editor.condition')}
          value={draft.condition}
          placeholder={uiText('hooks.condition.placeholder')}
          onInput={(event) => set('condition', event.currentTarget.value)}
        />
      </label>
      <label>
        {uiText('hooks.editor.actionKind')}
        <select
          aria-label={uiText('hooks.editor.actionKind')}
          value={currentChoice ?? ''}
          onChange={(event) => changeChoice(event.target.value as HookCreationChoice)}
        >
          {currentChoice === null ? <option value="">{actionKindLabel(action.kind)}</option> : null}
          {choices.map((value) => (
            <option key={value} value={value}>
              {choiceLabel(value)}
            </option>
          ))}
        </select>
      </label>
      <ActionEditorRow
        action={action}
        index={0}
        diagnostics={diagnostics}
        agents={agents}
        agencies={agencies}
        scripts={scripts}
        tools={tools}
        mcps={mcps}
        event={draft.event}
        onUpdate={setAction}
      />
      <label>
        {uiText('hooks.editor.failure')}
        <select
          value={action.failurePolicy}
          onChange={(event) => {
            const kind = event.target.value as HookActionEditorItem['failurePolicy'];
            setAction({ failurePolicy: kind, failurePolicyConfig: { kind } });
          }}
        >
          <option value="stop">{uiText('hooks.failure.stop')}</option>
          <option value="continue">{uiText('hooks.failure.continue')}</option>
          {action.failurePolicy === 'retry' || action.failurePolicy === 'fallback' ? (
            <option value={action.failurePolicy}>{action.failurePolicy}</option>
          ) : null}
        </select>
      </label>
      <p className="lk-hook-editor__help" data-hook-failure-note>
        {uiText(`hooks.failure.${action.failurePolicy}`)}
      </p>
    </section>
  );
}

function ActionEditorRow({
  action,
  index,
  diagnostics,
  agents,
  agencies,
  scripts,
  tools,
  mcps,
  event,
  onUpdate,
}: {
  action: HookActionEditorItem;
  index: number;
  diagnostics: Record<string, string>;
  agents: HookAgentOption[];
  agencies: Array<{ id: string; name: string }>;
  scripts: Array<{ id: string; name: string; permission: string; cwd: string }>;
  tools: Array<{ id: string; name: string }>;
  mcps: Array<{ id: string; name: string; tools: string[] }>;
  event: HookEventName;
  onUpdate: (patch: Partial<HookActionEditorItem>) => void;
}) {
  return (
    <div className="lk-hook-editor__action" data-action-kind={action.kind}>
      <ActionEffectSummary kind={action.kind} event={event} />
      <ActionKindFields action={action} agents={agents} agencies={agencies} scripts={scripts} tools={tools} mcps={mcps} event={event} onUpdate={onUpdate} />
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

function ActionEffectSummary({ kind, event }: { kind: HookActionKind; event: HookEventName }) {
  const guide: HookEffectGuide = resolveHookEffectGuide(kind, event);
  const inert = isInertOutcome(guide.outcome);
  return (
    <div className="lk-hook-editor__effect" role="group" data-effect-outcome={guide.outcome} aria-label={uiText('hooks.effect.title')}>
      <strong>{uiText('hooks.effect.title')}</strong>
      <p className="lk-hook-editor__help">{uiText(guide.descriptionKey)}</p>
      {guide.requirementKey ? (
        <p className="lk-hook-editor__help">{uiText('hooks.effect.requirement', { requirement: uiText(guide.requirementKey) })}</p>
      ) : null}
      {!eventAcceptsEffects(event) && guide.outcome === 'sideEffect' ? <p className="lk-hook-editor__help">{uiText('hooks.effect.noEffectEvent')}</p> : null}
      {inert ? (
        <p role="alert" className="lk-hook-editor__effect-warning" data-effect-inert="true">
          {uiText('hooks.effect.inertWarning')}
        </p>
      ) : null}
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
  agencies,
  scripts,
  tools,
  mcps,
  event,
  onUpdate,
}: ActionFieldsProps & {
  agents: HookAgentOption[];
  agencies: Array<{ id: string; name: string }>;
  scripts: Array<{ id: string; name: string; permission: string; cwd: string }>;
  tools: Array<{ id: string; name: string }>;
  mcps: Array<{ id: string; name: string; tools: string[] }>;
  event: HookEventName;
}) {
  if (action.kind === 'agent') return <AgentActionFields action={action} agents={agents} event={event} onUpdate={onUpdate} />;
  if (action.kind === 'agency') return <AgencyActionFields action={action} agencies={agencies} event={event} onUpdate={onUpdate} />;
  if (action.kind === 'script') return <ScriptActionFields action={action} scripts={scripts} onUpdate={onUpdate} />;
  // Compression is a native `transform` (id="compression"); expose its prompts as first-class fields.
  if (action.kind === 'transform' && action.reference === 'compression') return <CompressionActionFields action={action} onUpdate={onUpdate} />;
  if (action.kind === 'tool')
    return (
      <>
        <label>
          {uiText('hooks.editor.kind.tool')}
          <select aria-label={`${action.id} reference`} value={action.reference} onChange={(event) => onUpdate({ reference: event.currentTarget.value })}>
            <option value="">{uiText('hooks.editor.selectTool')}</option>
            {tools.map((tool) => (
              <option key={tool.id} value={tool.id}>
                {tool.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {uiText('hooks.editor.toolInput')}
          <textarea
            aria-label={`${action.id} input`}
            placeholder={uiText('hooks.editor.toolInputPlaceholder')}
            value={action.input}
            onInput={(event) => onUpdate({ input: event.currentTarget.value })}
          />
        </label>
        <p className="lk-hook-editor__help">{uiText('hooks.editor.toolAuthNote')}</p>
      </>
    );
  if (action.kind === 'mcp')
    return (
      <>
        <label>
          {uiText('hooks.editor.mcpServer')}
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
            <option value="">{uiText('hooks.editor.selectServer')}</option>
            {mcps.map((mcp) => (
              <option key={mcp.id} value={mcp.id}>
                {mcp.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {uiText('hooks.editor.mcpTool')}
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
            <option value="">{uiText('hooks.editor.selectTool')}</option>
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
          {uiText('hooks.editor.toolInput')}
          <textarea
            aria-label={`${action.id} input`}
            placeholder={uiText('hooks.editor.toolInputPlaceholder')}
            value={action.input}
            onInput={(event) => onUpdate({ input: event.currentTarget.value })}
          />
        </label>
        <p className="lk-hook-editor__help">{uiText('hooks.editor.mcpAuthNote')}</p>
      </>
    );
  return <GenericActionFields action={action} onUpdate={onUpdate} />;
}

function AgentActionFields({
  action,
  agents,
  event,
  onUpdate,
}: ActionFieldsProps & {
  agents: HookAgentOption[];
  event: HookEventName;
}) {
  const isCompressionEvent = event === 'context_limit_reached' || event === 'context_compression_before';
  const engineSource = action.engineSource ?? 'agent';
  const selectedAgent = agents.find((agent) => agent.id === action.reference);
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
      {isCompressionEvent ? (
        <label>
          {uiText('hooks.editor.compressionEngine')}
          <select
            aria-label={`${action.id} compression engine`}
            value={action.engineSource ?? 'agent'}
            onChange={(event) => onUpdate({ engineSource: event.target.value as HookActionEditorItem['engineSource'] })}
          >
            <option value="agent">{uiText('hooks.editor.compressionEngine.agent')}</option>
            <option value="conversation">{uiText('hooks.editor.compressionEngine.conversation')}</option>
          </select>
        </label>
      ) : null}
      {isCompressionEvent ? (
        <output className="lk-hook-editor__help" data-engine-source={engineSource} aria-label={`${action.id} engine source`}>
          {uiText('hooks.editor.engineSource.hint', { source: uiText(`hooks.editor.compressionEngine.${engineSource}`) })}
        </output>
      ) : null}
      {selectedAgent ? <AgentIoHints agent={selectedAgent} actionId={action.id} compression={isCompressionEvent} /> : null}
      <label>
        {uiText('hooks.editor.promptTemplate')}
        <textarea
          aria-label={`${action.id} prompt template`}
          placeholder={uiText('hooks.editor.promptPlaceholder')}
          value={action.promptTemplate ?? action.input}
          onInput={(event) => onUpdate({ promptTemplate: event.currentTarget.value })}
        />
      </label>
      <p className="lk-hook-editor__help">
        {uiText('hooks.editor.variables')}: {AGENT_PROMPT_VARIABLES.map((variable) => `{{${variable}}}`).join(', ')}
      </p>
      <MemoryScopeField action={action} onUpdate={onUpdate} />
      <output aria-label={`${action.id} prompt preview`}>{redactProtectedEditorValue(previewAgentPrompt(action.promptTemplate ?? action.input, event))}</output>
    </>
  );
}

/** Read-only hints from the selected agent's optional I/O profile. */
function AgentIoHints({ agent, actionId, compression }: { agent: HookAgentOption; actionId: string; compression: boolean }) {
  const contract = agent.ioProfile?.outputContract;
  if (!contract) return null;
  const mismatch = compression && contract.id !== CONTEXT_COMPRESSION_CONTRACT_ID;
  return (
    <section className="lk-hook-editor__io-hints" aria-label={`${actionId} agent io profile`} data-output-contract={contract.id}>
      <p className="lk-hook-editor__help">{uiText('hooks.editor.ioProfile.outputContract', { id: contract.id, version: contract.version })}</p>
      {mismatch ? (
        <p role="alert" className="lk-hook-editor__effect-warning" data-output-contract-mismatch="true">
          {uiText('hooks.editor.ioProfile.compressionMismatch', { expected: CONTEXT_COMPRESSION_CONTRACT_ID })}
        </p>
      ) : null}
    </section>
  );
}

/** Memory scope selector for delegated agent/agency actions (none/user/project/both). */
function MemoryScopeField({ action, onUpdate }: ActionFieldsProps) {
  return (
    <label>
      {uiText('hooks.editor.memoryScope')}
      <select
        aria-label={`${action.id} memory scope`}
        value={action.memoryScope ?? 'none'}
        onChange={(event) => onUpdate({ memoryScope: event.target.value as HookActionEditorItem['memoryScope'] })}
      >
        {(['none', 'user', 'project', 'both'] as const).map((scope) => (
          <option key={scope} value={scope}>
            {uiText(`hooks.editor.memoryScope.${scope}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

function previewAgentPrompt(template: string, event: HookEventName): string {
  try {
    return resolveAgentPromptTemplate(template, { name: event });
  } catch {
    return uiText('hooks.editor.invalidPrompt');
  }
}

function AgencyActionFields({
  action,
  agencies,
  event,
  onUpdate,
}: ActionFieldsProps & {
  agencies: Array<{ id: string; name: string }>;
  event: HookEventName;
}) {
  return (
    <>
      <label>
        {uiText('hooks.editor.agency')}
        <select aria-label={`${action.id} agency`} value={action.reference} onChange={(event) => onUpdate({ reference: event.target.value })}>
          <option value="">{uiText('hooks.editor.selectAgency')}</option>
          {agencies.map((agency) => (
            <option key={agency.id} value={agency.id}>
              {agency.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {uiText('hooks.editor.agencyInput')}
        <textarea
          aria-label={`${action.id} agency input`}
          placeholder={uiText('hooks.editor.promptPlaceholder')}
          value={action.promptTemplate ?? action.input}
          onInput={(event) => onUpdate({ promptTemplate: event.currentTarget.value })}
        />
      </label>
      <label className="lk-hook-editor__inline-toggle">
        <input
          type="checkbox"
          aria-label={`${action.id} await result`}
          checked={action.awaitResult ?? true}
          onChange={(event) => onUpdate({ awaitResult: event.target.checked })}
        />
        {uiText('hooks.editor.awaitResult')}
      </label>
      <p className="lk-hook-editor__help">{uiText((action.awaitResult ?? true) ? 'hooks.editor.awaitResultOn' : 'hooks.editor.awaitResultOff')}</p>
      <MemoryScopeField action={action} onUpdate={onUpdate} />
      <output aria-label={`${action.id} agency prompt preview`}>
        {redactProtectedEditorValue(previewAgentPrompt(action.promptTemplate ?? action.input, event))}
      </output>
    </>
  );
}

function CompressionActionFields({ action, onUpdate }: ActionFieldsProps) {
  const parsed = parseCompressionInput(action.input);
  const patch = (next: { systemPrompt?: string; taskPrompt?: string }) => onUpdate({ input: JSON.stringify({ ...parsed, ...next }) });
  return (
    <>
      <p className="lk-hook-editor__help">{uiText('hooks.editor.compressionHelp')}</p>
      <label>
        {uiText('hooks.editor.compressionSystemPrompt')}
        <textarea
          aria-label={`${action.id} compression system prompt`}
          value={parsed.systemPrompt ?? ''}
          onInput={(event) => patch({ systemPrompt: event.currentTarget.value })}
        />
      </label>
      <label>
        {uiText('hooks.editor.compressionTaskPrompt')}
        <textarea
          aria-label={`${action.id} compression task prompt`}
          value={parsed.taskPrompt ?? ''}
          onInput={(event) => patch({ taskPrompt: event.currentTarget.value })}
        />
      </label>
    </>
  );
}

function parseCompressionInput(input: string): { systemPrompt?: string; taskPrompt?: string } {
  if (!input.trim()) return {};
  try {
    const parsed = JSON.parse(input) as { systemPrompt?: unknown; taskPrompt?: unknown };
    return {
      ...(typeof parsed.systemPrompt === 'string' ? { systemPrompt: parsed.systemPrompt } : {}),
      ...(typeof parsed.taskPrompt === 'string' ? { taskPrompt: parsed.taskPrompt } : {}),
    };
  } catch {
    return {};
  }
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
        {uiText('hooks.editor.skillScript')}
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
        {uiText('hooks.editor.scriptParams')}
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
  if (action.kind === 'command')
    return (
      <label>
        {uiText('hooks.editor.command')}
        <textarea
          aria-label={`${action.id} input`}
          placeholder={uiText('hooks.editor.commandPlaceholder')}
          value={redactProtectedEditorValue(action.input)}
          onInput={(event) => onUpdate({ input: event.currentTarget.value })}
        />
      </label>
    );
  if (action.kind === 'retrieval')
    return (
      <>
        <label>
          {uiText('hooks.editor.retrievalSource')}
          <input
            aria-label={`${action.id} reference`}
            value={redactProtectedEditorValue(action.reference)}
            onInput={(event) => onUpdate({ reference: event.currentTarget.value })}
          />
        </label>
        <label>
          {uiText('hooks.editor.query')}
          <textarea
            aria-label={`${action.id} input`}
            placeholder={uiText('hooks.editor.queryPlaceholder')}
            value={redactProtectedEditorValue(action.input)}
            onInput={(event) => onUpdate({ input: event.currentTarget.value })}
          />
        </label>
      </>
    );
  if (action.kind === 'transform')
    return (
      <>
        <label>
          {uiText('hooks.editor.transformId')}
          <input
            aria-label={`${action.id} reference`}
            value={redactProtectedEditorValue(action.reference)}
            onInput={(event) => onUpdate({ reference: event.currentTarget.value })}
          />
        </label>
        <label>
          {uiText('hooks.editor.transformConfig')}
          <textarea
            aria-label={`${action.id} input`}
            placeholder={uiText('hooks.editor.transformConfigPlaceholder')}
            value={redactProtectedEditorValue(action.input)}
            onInput={(event) => onUpdate({ input: event.currentTarget.value })}
          />
        </label>
      </>
    );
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
