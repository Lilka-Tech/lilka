import { useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ActionFailurePolicySchema, HookActionConfigSchema, type HookEventName } from '@/server/shared/hooks';
import { emptyHookDraft, HookActionEditor, type HookActionEditorItem, type HookDraft, isCompressionAction } from './HookActionEditor';
import { eventsByFamily, findEvent, HOOK_EVENTS } from './hook-moments';
import './scoped-hooks.css';

export type HookScope = 'user' | 'project' | 'agent';
export interface HookOwner {
  type: HookScope;
  id: string;
}
interface SavedDefinition {
  id: string;
  revision: number;
  event: HookEventName;
  resolution: HookDraft['resolution'];
  enabled: boolean;
  condition: unknown;
  actions: Array<{
    id: string;
    enabled: boolean;
    order: number;
    config: Record<string, unknown>;
    failurePolicy: Record<string, unknown>;
  }>;
}
function definitionId(definition: SavedDefinition | null): string {
  return definition?.id ?? '';
}

export function hookOwner(type: HookScope, id: string): HookOwner {
  return { type, id };
}
export function scopeContext(scope: HookScope): string {
  if (scope === 'user') return uiText('hooks.scope.userHelp');
  if (scope === 'project') return uiText('hooks.scope.projectHelp');
  return uiText('hooks.scope.agentHelp');
}

function useHookActionOptions(owner: HookOwner) {
  const agentsQuery = trpc.agentRouter?.queryAgents?.useQuery?.();
  const toolsQuery = trpc.toolRouter?.queryTools?.useQuery?.();
  const mcpsQuery = trpc.mcpRouter?.queryMcps?.useQuery?.();
  const agents = agentsQuery?.data ?? [];
  const projectId = projectIdForOwner(owner, agents);
  const agenciesQuery = trpc.agencyRouter?.queryAgencies?.useQuery?.();
  const skillsQuery = trpc.skillRouter?.querySkills?.useQuery?.({
    projectId: projectId ?? undefined,
  });
  const agentOptions = useMemo(
    () =>
      agents
        // Project/Agent scope: restrict to agents of that specific project. User (global) scope has
        // no specific project, so it cannot filter by one and shows the available agents.
        .filter((agent) => (projectId ? agent.scopeProjectId === projectId : true))
        .map((agent) => ({
          id: agent.id,
          name: agent.displayName ?? agent.name,
          engine: agent.executionSequence?.map((step) => String(step.name)).join(' → ') || String(agent.model?.name ?? '—'),
          // System 2 = multi-engine / decision loop; System 1 = single engine.
          system: ((agent.executionSequence?.length ?? 0) > 1 || agent.decisionEngineId ? 'system2' : 'system1') as 'system1' | 'system2',
        })),
    [agents, projectId],
  );
  const agencyOptions = useMemo(
    () =>
      ((agenciesQuery?.data ?? []) as Array<{ id: string; name: string; projectId?: string | null }>)
        .filter((agency) => !agency.projectId || agency.projectId === projectId)
        .map((agency) => ({ id: agency.id, name: agency.name })),
    [agenciesQuery?.data, projectId],
  );
  const scriptOptions = useMemo(
    () =>
      (skillsQuery?.data ?? [])
        .filter((skill) => !skill.originProjectId || skill.originProjectId === projectId)
        .flatMap((skill) => scriptsFromManifest(skill.id, skill.name, skill.files?.find((file) => file.path === 'manifest.json')?.content, projectId)),
    [skillsQuery?.data, projectId],
  );
  const toolOptions = (toolsQuery?.data ?? [])
    .filter((tool) => !tool.projectId || tool.projectId === projectId)
    .map((tool) => ({ id: tool.id, name: tool.name }));
  const mcpOptions = (
    (mcpsQuery?.data ?? []) as Array<{
      id: string;
      name: string;
      tools?: Array<{ name: string }>;
    }>
  ).map((mcp) => ({
    id: mcp.id,
    name: mcp.name,
    tools: (mcp.tools ?? []).map((tool) => tool.name),
  }));
  return { projectId, agentOptions, agencyOptions, scriptOptions, toolOptions, mcpOptions };
}

function projectIdForOwner(owner: HookOwner, agents: Array<{ id: string; scopeProjectId?: string | null }>): string | null {
  if (owner.type === 'project') return owner.id;
  if (owner.type === 'agent') return agents.find((agent) => agent.id === owner.id)?.scopeProjectId ?? null;
  return null;
}

function scriptsFromManifest(skillId: string, skillName: string, manifest: string | undefined, projectId: string | null) {
  if (!manifest) return [];
  try {
    const parsed = JSON.parse(manifest) as {
      scripts?: Array<{ name: string }>;
    };
    return (parsed.scripts ?? []).map((script) => ({
      id: `${skillId}:${script.name}`,
      name: `${skillName} / ${script.name}`,
      cwd: projectId ? 'project' : 'user',
      permission: 'registered Skill',
    }));
  } catch {
    return [];
  }
}

type MutationDraft = ReturnType<typeof toMutationDraft>;

async function persistHookDraft({
  owner,
  draft,
  selected,
  onPersist,
  validateDraft,
  createDraft,
  updateDraft,
  reload,
  setDiagnostics,
}: {
  owner: HookOwner;
  draft: HookDraft;
  selected: SavedDefinition | null;
  onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>;
  validateDraft: (draft: MutationDraft) => Promise<{
    valid: boolean;
    diagnostics: Array<{ path: string; code: string }>;
  }>;
  createDraft: (draft: MutationDraft) => Promise<unknown>;
  updateDraft: (selected: SavedDefinition, draft: MutationDraft) => Promise<unknown>;
  reload: () => Promise<SavedDefinition[] | undefined>;
  setDiagnostics: (diagnostics: Record<string, string>) => void;
}): Promise<SavedDefinition | null> {
  if (onPersist) {
    await onPersist(owner, draft);
    return null;
  }
  const mutationDraft = toMutationDraft(owner, draft);
  const checked = await validateDraft(mutationDraft);
  if (!checked.valid) {
    setDiagnostics(Object.fromEntries(checked.diagnostics.map((item) => [diagnosticPath(item.path), item.code])));
    throw new Error(uiText('hooks.scope.validationFailed'));
  }
  const created = selected ? null : ((await createDraft(mutationDraft)) as SavedDefinition | null);
  if (selected) await updateDraft(selected, mutationDraft);
  const definitions = await reload();
  const saved = definitions?.find((definition) => definition.id === (selected?.id ?? created?.id));
  if (!saved) throw new Error(uiText('hooks.scope.reloadFailed'));
  return saved;
}

function diagnosticPath(path: string): string {
  if (path.startsWith('actions.')) return path;
  return /^\d/.test(path) ? `actions.${path}` : path;
}

function useScopedHookQueries(owner: HookOwner, onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>) {
  const useHooksQuery = trpc.hookConfigurationRouter?.listHooks?.useQuery ?? (() => ({ data: undefined, refetch: async () => ({ data: undefined }) }));
  const query = useHooksQuery({ owner }, { enabled: !onPersist });
  const mutations = useScopedHookMutations();
  const settingsQuery = trpc.userSettingsRouter?.queryUserSettings?.useQuery?.();
  return { query, ...mutations, settingsQuery };
}

function useScopedHookMutations() {
  const useCreateHook = trpc.hookConfigurationRouter?.createHook?.useMutation ?? (() => ({ mutateAsync: async () => undefined }));
  const useUpdateHook = trpc.hookConfigurationRouter?.updateHook?.useMutation ?? (() => ({ mutateAsync: async () => undefined }));
  const useValidate = trpc.hookConfigurationRouter?.validateHookDraft?.useMutation ?? (() => ({ mutateAsync: async () => ({ valid: true, diagnostics: [] }) }));
  const create = useCreateHook();
  const update = useUpdateHook();
  const validate = useValidate();
  return { create, update, validate };
}

/** The event a saved definition targets, or null when it is not part of the named catalog. */
function definitionEvent(definition: SavedDefinition): HookEventName | null {
  return findEvent(definition.event) ? definition.event : null;
}

const ScopedHookConfigurationWithOwnerKey = ({
  owner,
  inheritedScopes = [],
  onPersist,
}: {
  owner: HookOwner;
  inheritedScopes?: HookScope[];
  onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>;
}) => <ScopedHookConfiguration key={`${owner.type}:${owner.id}`} owner={owner} inheritedScopes={inheritedScopes} onPersist={onPersist} />;

export { ScopedHookConfigurationWithOwnerKey as ScopedHookConfiguration };

function ScopedHookConfiguration({
  owner,
  inheritedScopes,
  onPersist,
}: {
  owner: HookOwner;
  inheritedScopes: HookScope[];
  onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>;
}) {
  const [selectedEvent, setSelectedEvent] = useState<HookEventName>('user_message_before');
  const { query } = useScopedHookQueries(owner, onPersist);
  const { projectId, agentOptions, agencyOptions, scriptOptions, toolOptions, mcpOptions } = useHookActionOptions(owner);
  const definitions = query.data as SavedDefinition[] | undefined;
  const countForEvent = (event: HookEventName) => (definitions ?? []).filter((definition) => definitionEvent(definition) === event).length;
  if (!onPersist && definitions === undefined) {
    return (
      <section className="lk-scoped-hooks" aria-label={uiText('hooks.scope.configuration', { scope: owner.type })} data-hook-scope={owner.type}>
        <ScopeHeader owner={owner} inheritedScopes={inheritedScopes} ownedCount={0} />
        <p role="status">{uiText('hooks.scope.loading')}</p>
      </section>
    );
  }
  const descriptor = findEvent(selectedEvent) ?? HOOK_EVENTS[0];
  return (
    <section aria-label={uiText('hooks.scope.configuration', { scope: owner.type })} data-hook-scope={owner.type} className="lk-scoped-hooks">
      <ScopeHeader owner={owner} inheritedScopes={inheritedScopes} ownedCount={definitions?.length ?? 0} />
      <nav className="lk-scoped-hooks__event-list" aria-label={uiText('hooks.event.nav')}>
        {eventsByFamily().map(({ family, events }) => (
          <div key={family} className="lk-scoped-hooks__event-family" data-hook-event-family={family}>
            <h5>{uiText(`hooks.family.${family}`)}</h5>
            {events.map((candidate) => (
              <button
                type="button"
                key={candidate.event}
                data-hook-event={candidate.event}
                aria-current={selectedEvent === candidate.event ? 'page' : undefined}
                onClick={() => setSelectedEvent(candidate.event)}
              >
                <strong>{uiText(candidate.labelKey)}</strong>
                <span>{uiText('hooks.event.count', { count: countForEvent(candidate.event) })}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      <section className="lk-scoped-hooks__selected-event" data-hook-event-panel={descriptor.event}>
        <header>
          <h4>{uiText(descriptor.labelKey)}</h4>
          <p>{uiText(descriptor.helpKey)}</p>
        </header>
        <div className="lk-scoped-hooks__phases">
          <HookEventLane
            key={descriptor.event}
            owner={owner}
            event={descriptor.event}
            label={uiText(descriptor.labelKey)}
            help={uiText(descriptor.helpKey)}
            definitions={definitions?.filter((definition) => definitionEvent(definition) === descriptor.event) ?? []}
            agents={agentOptions}
            agencies={agencyOptions}
            scripts={scriptOptions}
            tools={toolOptions}
            mcps={mcpOptions}
            projectId={projectId}
            onPersist={onPersist}
            reload={async () => (await query.refetch()).data as SavedDefinition[] | undefined}
          />
        </div>
      </section>
    </section>
  );
}

type HookEventLaneProps = {
  owner: HookOwner;
  event: HookEventName;
  label: string;
  help: string;
  definitions: SavedDefinition[];
  agents: Array<{ id: string; name: string; engine: string; system?: 'system1' | 'system2' }>;
  agencies: Array<{ id: string; name: string }>;
  scripts: Array<{ id: string; name: string; permission: string; cwd: string }>;
  tools: Array<{ id: string; name: string }>;
  mcps: Array<{ id: string; name: string; tools: string[] }>;
  projectId: string | null;
  onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>;
  reload: () => Promise<SavedDefinition[] | undefined>;
};

function HookEventLane(props: HookEventLaneProps) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [savedOwner, setSavedOwner] = useState<HookOwner | null>(null);
  const actionCount = props.definitions.reduce((total, definition) => total + definition.actions.length, 0);
  const disabledCount = props.definitions.filter((definition) => !definition.enabled).length;
  // Opening an event with no rules configured jumps straight into the editor —
  // no intermediate "Configure" button. Existing rules render their editors inline.
  const showNewEditor = adding || (open && props.definitions.length === 0);
  return (
    <section className="lk-scoped-hooks__phase" data-hook-event={props.event}>
      <button type="button" className="lk-scoped-hooks__phase-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>{props.label}</strong>
        <span>
          {props.definitions.length
            ? `${props.definitions.length} regra(s) · ${actionCount} ação(ões)${disabledCount ? ` · ${disabledCount} desativada(s)` : ''}`
            : props.owner.type === 'user'
              ? 'Sem regras configuradas'
              : 'Sem regras próprias; pode haver regras herdadas'}
        </span>
      </button>
      {open ? (
        <div className="lk-scoped-hooks__phase-content">
          <p className="lk-scoped-hooks__phase-help">{props.help}</p>
          {props.definitions.map((definition) => (
            <HookRuleEditor key={`${definition.id}:${definition.revision}`} {...props} saved={definition} onSaved={() => setSavedOwner(props.owner)} />
          ))}
          {showNewEditor ? (
            <HookRuleEditor key="new" {...props} saved={null} onCreated={() => setAdding(false)} onSaved={() => setSavedOwner(props.owner)} />
          ) : null}
          {!showNewEditor && props.definitions.length ? (
            <button type="button" className="lk-scoped-hooks__add-rule" onClick={() => setAdding(true)}>
              Adicionar outra ação neste evento
            </button>
          ) : null}
          {savedOwner ? (
            <output aria-label={uiText('hooks.scope.savedOwner')}>
              {savedOwner.type}:{savedOwner.id}
            </output>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function HookRuleEditor({
  owner,
  event,
  agents,
  agencies,
  scripts,
  tools,
  mcps,
  onPersist,
  reload,
  saved,
  onCreated,
  onSaved,
}: HookEventLaneProps & {
  saved: SavedDefinition | null;
  onCreated?: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<HookDraft>(() => (saved ? fromSavedDefinition(saved) : { ...emptyHookDraft(), event }));
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const { create, update, validate } = useScopedHookMutations();
  const save = async () => {
    setError(null);
    setDiagnostics({});
    setSaving(true);
    try {
      const result = await persistHookDraft({
        owner,
        draft: { ...draft, event },
        selected: saved,
        onPersist,
        validateDraft: (mutationDraft) => validate.mutateAsync({ draft: mutationDraft } as never),
        createDraft: (mutationDraft) => create.mutateAsync({ draft: mutationDraft } as never),
        updateDraft: (definition, mutationDraft) =>
          update.mutateAsync({
            id: definition.id,
            expectedRevision: definition.revision,
            draft: mutationDraft,
          } as never),
        reload,
        setDiagnostics,
      });
      onSaved();
      if (result) {
        setDraft(fromSavedDefinition(result));
        if (!saved) onCreated?.();
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };
  return (
    <HookRuleFields
      owner={owner}
      saved={saved}
      draft={draft}
      setDraft={setDraft}
      diagnostics={diagnostics}
      agents={agents}
      agencies={agencies}
      scripts={scripts}
      tools={tools}
      mcps={mcps}
      saving={saving}
      save={save}
      error={error}
    />
  );
}

function HookRuleFields({
  owner,
  saved,
  draft,
  setDraft,
  diagnostics,
  agents,
  agencies,
  scripts,
  tools,
  mcps,
  saving,
  save,
  error,
}: {
  owner: HookOwner;
  saved: SavedDefinition | null;
  draft: HookDraft;
  setDraft: (draft: HookDraft) => void;
  diagnostics: Record<string, string>;
  agents: HookEventLaneProps['agents'];
  agencies: HookEventLaneProps['agencies'];
  scripts: HookEventLaneProps['scripts'];
  tools: HookEventLaneProps['tools'];
  mcps: HookEventLaneProps['mcps'];
  saving: boolean;
  save: () => Promise<void>;
  error: string | null;
}) {
  return (
    <div className="lk-scoped-hooks__rule" data-hook-definition-id={definitionId(saved)}>
      <HookActionEditor
        key={saved ? `${saved.id}:${saved.revision}` : 'new'}
        initial={draft}
        onChange={setDraft}
        diagnostics={diagnostics}
        agents={agents}
        agencies={agencies}
        scripts={scripts}
        tools={tools}
        mcps={mcps}
        lockedEvent
      />
      <button className="lk-scoped-hooks__save" type="button" disabled={saving} onClick={() => void save()}>
        {uiText('hooks.scope.save', { scope: owner.type })}
      </button>
      <ScopeFeedback error={error} savedOwner={null} />
    </div>
  );
}

function ScopeHeader({ owner, inheritedScopes, ownedCount }: { owner: HookOwner; inheritedScopes: HookScope[]; ownedCount: number }) {
  return (
    <>
      <header>
        <h3>
          {uiText('hooks.scope.title', {
            scope: owner.type[0].toUpperCase() + owner.type.slice(1),
          })}
        </h3>
        <p>{scopeContext(owner.type)}</p>
      </header>
      {inheritedScopes.length ? (
        <p data-inherited-hook-scopes>
          {uiText('hooks.scope.inherited', {
            scopes: inheritedScopes.join(' → '),
          })}
        </p>
      ) : null}
      {ownedCount ? <p>{uiText('hooks.scope.ownedCount', { count: ownedCount })}</p> : null}
    </>
  );
}

function ScopeFeedback({ error, savedOwner }: { error: string | null; savedOwner: HookOwner | null }) {
  return (
    <>
      {error ? <p role="alert">{error}</p> : null}
      {savedOwner ? (
        <output aria-label={uiText('hooks.scope.savedOwner')}>
          {savedOwner.type}:{savedOwner.id}
        </output>
      ) : null}
    </>
  );
}
function parseArgs(value: string): string[] {
  const parsed = JSON.parse(value);
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) throw new Error('HOOK_SCRIPT_INVALID_ARGUMENTS');
  return parsed;
}
function actionConfig(action: HookActionEditorItem) {
  const base = actionBaseConfig(action);
  const previous = action.config ?? {};
  switch (action.kind) {
    case 'agent':
      return { ...previous, ...base, ...agentActionConfig(action) };
    case 'agency':
      return { ...previous, ...base, ...agencyActionConfig(action) };
    case 'script':
      return { ...previous, ...base, ...scriptActionConfig(action) };
    case 'command':
      return { ...previous, ...base, ...commandActionConfig(action, previous) };
    case 'tool':
      return {
        ...previous,
        ...base,
        tool: { type: 'tool', id: action.reference },
        inputTemplate: action.input,
      };
    case 'mcp':
      return { ...previous, ...base, ...mcpActionConfig(action, previous) };
    case 'retrieval':
      return {
        ...previous,
        ...base,
        ...retrievalActionConfig(action, previous),
      };
    case 'transform':
      return {
        ...previous,
        ...base,
        ...transformActionConfig(action, previous),
      };
  }
}

function actionBaseConfig(action: HookActionEditorItem) {
  return {
    id: action.id,
    // Actions no longer carry their own enabled/condition toggles; the Hook-level enabled governs.
    enabled: true,
    order: action.order,
    condition: null,
    kind: action.kind,
  };
}

function agentActionConfig(action: HookActionEditorItem) {
  return {
    agent: { type: 'agent', id: action.reference },
    inputTemplate: action.promptTemplate ?? action.input,
    ...(action.memoryScope ? { memoryScope: action.memoryScope } : {}),
    timeoutMs: action.timeoutMs ?? 30_000,
  };
}

function agencyActionConfig(action: HookActionEditorItem) {
  return {
    agency: { type: 'agency', id: action.reference },
    inputTemplate: action.promptTemplate ?? action.input,
    awaitResult: action.awaitResult ?? true,
    ...(action.memoryScope ? { memoryScope: action.memoryScope } : {}),
    timeoutMs: action.timeoutMs ?? 30_000,
  };
}

function mcpActionConfig(action: HookActionEditorItem, previous: Record<string, unknown>) {
  return {
    server: { type: 'mcp', id: action.reference },
    toolName: previous.toolName ?? '',
    inputTemplate: action.input,
  };
}

function retrievalActionConfig(action: HookActionEditorItem, previous: Record<string, unknown>) {
  return {
    source: { type: 'retrieval', id: action.reference },
    queryTemplate: action.input,
    limit: previous.limit ?? 10,
  };
}

function transformActionConfig(action: HookActionEditorItem, previous: Record<string, unknown>) {
  const id = action.reference || String((previous.transform as { id?: string } | undefined)?.id ?? '');
  return {
    transform: { type: 'transform', id },
    config: action.input ? JSON.parse(action.input) : (previous.config ?? {}),
  };
}

function scriptActionConfig(action: HookActionEditorItem) {
  return {
    script: { type: 'script', id: action.reference },
    args: parseArgs(action.scriptArgs ?? '[]'),
    timeoutMs: action.timeoutMs ?? 30_000,
    outputLimit: action.outputLimit ?? 10_000,
  };
}

function commandActionConfig(action: HookActionEditorItem, previous: Record<string, unknown>) {
  return {
    argv: parseArgs(action.input),
    cwd: previous.cwd ?? 'project',
    timeoutMs: previous.timeoutMs ?? 30_000,
    outputLimit: previous.outputLimit ?? 10_000,
  };
}
function failurePolicy(action: HookActionEditorItem) {
  if (action.failurePolicy === 'retry')
    return {
      kind: 'retry',
      maxAttempts: action.failurePolicyConfig?.maxAttempts ?? 2,
      delayMs: action.failurePolicyConfig?.delayMs ?? 0,
    };
  if (action.failurePolicy === 'fallback')
    return {
      kind: 'fallback',
      actionId: action.failurePolicyConfig?.actionId ?? '',
    };
  return { kind: action.failurePolicy };
}
export function toMutationDraft(owner: HookOwner, draft: HookDraft) {
  return {
    owner,
    event: draft.event,
    resolution: draft.resolution,
    enabled: draft.enabled,
    order: 0,
    // Run conditions were removed from the UI: a Hook simply runs when enabled.
    condition: null,
    actions: draft.actions.map((action) => ({
      config: HookActionConfigSchema.parse(actionConfig(action)),
      failurePolicy: ActionFailurePolicySchema.parse(failurePolicy(action)),
    })),
  };
}
function fromSavedDefinition(saved: SavedDefinition): HookDraft {
  return {
    event: saved.event,
    resolution: saved.resolution,
    enabled: saved.enabled,
    condition: saved.condition ? JSON.stringify(saved.condition) : '',
    actions: saved.actions.map(fromSavedAction),
  };
}

function fromSavedAction(action: SavedDefinition['actions'][number]): HookActionEditorItem {
  const config = action.config;
  const kind = String(config.kind) as HookActionEditorItem['kind'];
  const reference = savedActionReference(config);
  return {
    id: action.id,
    kind,
    enabled: action.enabled,
    order: action.order,
    reference: reference?.id ?? '',
    input: savedActionInput(kind, config),
    promptTemplate: savedPromptTemplate(kind, config),
    scriptArgs: savedScriptArgs(kind, config),
    timeoutMs: typeof config.timeoutMs === 'number' ? config.timeoutMs : undefined,
    outputLimit: typeof config.outputLimit === 'number' ? config.outputLimit : undefined,
    awaitResult: kind === 'agency' ? config.awaitResult !== false : undefined,
    memoryScope:
      (kind === 'agent' || kind === 'agency') && typeof config.memoryScope === 'string'
        ? (config.memoryScope as HookActionEditorItem['memoryScope'])
        : undefined,
    condition: config.condition ? JSON.stringify(config.condition) : '',
    failurePolicy: String(action.failurePolicy.kind) as HookActionEditorItem['failurePolicy'],
    failurePolicyConfig: action.failurePolicy,
    config,
  };
}

function savedActionReference(config: Record<string, unknown>): { id?: string } | undefined {
  return (config.agent ?? config.agency ?? config.script ?? config.tool ?? config.server ?? config.source ?? config.transform) as { id?: string } | undefined;
}

function savedActionInput(kind: HookActionEditorItem['kind'], config: Record<string, unknown>): string {
  if (['tool', 'mcp'].includes(kind)) return String(config.inputTemplate ?? '');
  if (kind === 'retrieval') return String(config.queryTemplate ?? '');
  if (kind === 'command') return JSON.stringify(config.argv ?? []);
  if (kind === 'transform') return JSON.stringify(config.config ?? {});
  return '';
}

function savedPromptTemplate(kind: HookActionEditorItem['kind'], config: Record<string, unknown>): string | undefined {
  return kind === 'agent' || kind === 'agency' ? String(config.inputTemplate ?? '') : undefined;
}

function savedScriptArgs(kind: HookActionEditorItem['kind'], config: Record<string, unknown>): string | undefined {
  return kind === 'script' ? JSON.stringify(config.args ?? []) : undefined;
}
