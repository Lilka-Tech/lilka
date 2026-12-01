import { useMemo, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { ZodError } from 'zod';
import { EditorialBadge } from '@/client/lilka/components/ui/EditorialSurface';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ActionFailurePolicySchema, HookActionConfigSchema, HookConditionSchema, type HookEventName } from '@/server/shared/hooks';
import type { HookDecisionPrelude } from '@/server/shared/hooks/hook-decision-prelude.schema';
import { DotAgentsHookPanel } from './DotAgentsHookPanel';
import { emptyHookDraft, HookActionEditor, type HookActionEditorItem, type HookAgentOption, type HookDraft } from './HookActionEditor';
import { parseHookCondition } from './hook-condition-helpers';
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
  order?: number;
  condition: unknown;
  decisionPrelude?: HookDecisionPrelude | null;
  actions: Array<{
    id: string;
    enabled: boolean;
    order: number;
    parallel?: boolean;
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
        // Project and agent Hooks can use project agents and shared global agents.
        // User Hooks can reference only shared global agents.
        .filter(
          (agent) =>
            agent.id !== (owner.type === 'agent' ? owner.id : undefined) &&
            (projectId ? agent.scopeProjectId === projectId || !agent.scopeProjectId : !agent.scopeProjectId),
        )
        .map((agent) => ({
          id: agent.id,
          name: agent.displayName ?? agent.name,
          engine: agent.executionSequence?.map((step) => String(step.name)).join(' → ') || String(agent.model?.name ?? '—'),
          ...ioProfileHint(agent),
        })),
    [agents, projectId, owner.type, owner.id],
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

/** Extracts the optional output contract reference from an agent's I/O profile, if present. */
function ioProfileHint(agent: unknown): Pick<HookAgentOption, 'ioProfile'> {
  const contract = (agent as { ioProfile?: { outputContract?: { id?: unknown; version?: unknown } } }).ioProfile?.outputContract;
  return contract && typeof contract.id === 'string' && typeof contract.version === 'number'
    ? { ioProfile: { outputContract: { id: contract.id, version: contract.version } } }
    : {};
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
  const inRouter = useInRouterContext();
  const utils = trpc.useUtils();
  const [exporting, setExporting] = useState(false);
  const [clonedId, setClonedId] = useState<string | null>(null);
  const cloneProject = trpc.projectRouter.cloneLocalProjectSnapshot.useMutation();
  const createOwnedCopy = async () => {
    setExportError(null);
    try {
      const copy = await cloneProject.mutateAsync({ projectId: owner.id });
      setClonedId(copy.id);
      await utils.projectRouter.invalidate();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : String(error));
    }
  };
  const [exportError, setExportError] = useState<string | null>(null);
  const exportLegacyBackup = async () => {
    if (owner.type !== 'project') return;
    setExporting(true);
    setExportError(null);
    try {
      const snapshot = await utils.projectRouter.buildProjectSnapshot.fetch({ projectId: owner.id });
      const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `lilka-project-${owner.id}-backup.json`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };
  const [selectedEvent, setSelectedEvent] = useState<HookEventName>(() => {
    const requested = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('event');
    return HOOK_EVENTS.find((item) => item.event === requested)?.event ?? 'user_message_before';
  });
  const { query } = useScopedHookQueries(owner, onPersist);
  const { projectId, agentOptions, agencyOptions, scriptOptions, toolOptions, mcpOptions } = useHookActionOptions(owner);
  const definitions = query.data as SavedDefinition[] | undefined;
  const countForEvent = (event: HookEventName) => (definitions ?? []).filter((definition) => definitionEvent(definition) === event).length;
  const families = useMemo(() => eventsByFamily(), []);

  if (!onPersist && definitions === undefined) {
    return (
      <section className="lk-scoped-hooks" aria-label={uiText('hooks.scope.configuration', { scope: owner.type })} data-hook-scope={owner.type}>
        <ScopeHeader owner={owner} inheritedScopes={inheritedScopes} ownedCount={0} />
        {query.error ? (
          <div className="lk-scoped-hooks__callout lk-scoped-hooks__callout--error">
            <p role="alert">{query.error.message.includes('HOOK_OWNER_LEGACY_UNVERIFIED') ? uiText('hooks.owner.legacyUnverified') : query.error.message}</p>
          </div>
        ) : (
          <div className="lk-scoped-hooks__callout">
            <p role="status">{uiText('hooks.scope.loading')}</p>
          </div>
        )}
        {query.error?.message.includes('HOOK_OWNER_LEGACY_UNVERIFIED') && owner.type === 'project' && (
          <div className="lk-scoped-hooks__legacy-actions">
            <p>{uiText('hooks.owner.exportExplanation')}</p>
            <button type="button" className="lk-scoped-hooks__secondary-btn" disabled={exporting} onClick={() => void exportLegacyBackup()}>
              {uiText('hooks.owner.exportBackup')}
            </button>
            <p>{uiText('hooks.owner.cloneExplanation')}</p>
            <button
              data-project-clone
              type="button"
              className="lk-scoped-hooks__secondary-btn"
              disabled={cloneProject.isPending || Boolean(clonedId)}
              onClick={() => void createOwnedCopy()}
            >
              {uiText('hooks.owner.clone')}
            </button>
            {clonedId &&
              (inRouter ? (
                <Link className="lk-scoped-hooks__legacy-link" to={`/projects/${clonedId}/harness/settings/hooks`}>
                  {uiText('hooks.owner.openCopy')}
                </Link>
              ) : (
                <a className="lk-scoped-hooks__legacy-link" href={`#/projects/${clonedId}/harness/settings/hooks`}>
                  {uiText('hooks.owner.openCopy')}
                </a>
              ))}
            {exportError && <p role="alert">{exportError}</p>}
          </div>
        )}
      </section>
    );
  }

  const descriptor = findEvent(selectedEvent) ?? HOOK_EVENTS[0];
  const eventDefinitions = definitions?.filter((definition) => definitionEvent(definition) === descriptor.event) ?? [];

  return (
    <section aria-label={uiText('hooks.scope.configuration', { scope: owner.type })} data-hook-scope={owner.type} className="lk-scoped-hooks">
      <ScopeHeader owner={owner} inheritedScopes={inheritedScopes} ownedCount={definitions?.length ?? 0} />
      {owner.type === 'project' ? <DotAgentsHookPanel projectId={owner.id} onChanged={() => void query.refetch()} /> : null}

      <div className="lk-scoped-hooks__layout">
        <aside className="lk-scoped-hooks__sidebar" aria-label={uiText('hooks.event.nav')}>
          <label className="lk-scoped-hooks__event-picker">
            <span>{uiText('hooks.event.nav')}</span>
            <select
              aria-label={uiText('hooks.event.nav')}
              data-hook-event-select
              value={selectedEvent}
              onChange={(event) => setSelectedEvent(event.target.value as HookEventName)}
            >
              {families.map(({ family, events }) => (
                <optgroup key={family} label={uiText(`hooks.family.${family}`)}>
                  {events.map((candidate) => (
                    <option key={candidate.event} value={candidate.event} data-hook-event={candidate.event}>
                      {uiText(candidate.labelKey)} · {uiText('hooks.event.count', { count: countForEvent(candidate.event) })}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>

          <nav className="lk-scoped-hooks__event-rail">
            {families.map(({ family, events }) => (
              <div key={family} className="lk-scoped-hooks__family">
                <div className="lk-scoped-hooks__family-label">{uiText(`hooks.family.${family}`)}</div>
                <div className="lk-scoped-hooks__family-list">
                  {events.map((candidate) => {
                    const count = countForEvent(candidate.event);
                    const active = candidate.event === descriptor.event;
                    return (
                      <button
                        key={candidate.event}
                        type="button"
                        aria-current={active ? 'true' : undefined}
                        className={`lk-scoped-hooks__event-item ${active ? 'is-active' : ''}`}
                        onClick={() => setSelectedEvent(candidate.event)}
                      >
                        <span className="lk-scoped-hooks__event-name">{uiText(candidate.labelKey)}</span>
                        <span className={`lk-scoped-hooks__event-badge ${count > 0 ? 'has-rules' : ''}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </aside>

        <section className="lk-scoped-hooks__selected-event" data-hook-event-panel={descriptor.event}>
          <header className="lk-scoped-hooks__event-header">
            <div className="lk-scoped-hooks__event-header-top">
              <span className="lk-scoped-hooks__eyebrow">{uiText(`hooks.family.${descriptor.family}`)}</span>
              <EditorialBadge mono tone={eventDefinitions.length > 0 ? 'accent' : 'neutral'}>
                {descriptor.event}
              </EditorialBadge>
              {eventDefinitions.length > 0 ? (
                <EditorialBadge tone="ok">{uiText('hooks.event.count', { count: eventDefinitions.length })}</EditorialBadge>
              ) : null}
            </div>
            <h4>{uiText(descriptor.labelKey)}</h4>
            <p>{uiText(descriptor.helpKey)}</p>
          </header>

          <HookEventLane
            key={descriptor.event}
            owner={owner}
            event={descriptor.event}
            label={uiText(descriptor.labelKey)}
            help={uiText(descriptor.helpKey)}
            definitions={eventDefinitions}
            agents={agentOptions}
            agencies={agencyOptions}
            scripts={scriptOptions}
            tools={toolOptions}
            mcps={mcpOptions}
            projectId={projectId}
            onPersist={onPersist}
            reload={async () => (await query.refetch()).data as SavedDefinition[] | undefined}
          />
        </section>
      </div>
    </section>
  );
}

type HookEventLaneProps = {
  owner: HookOwner;
  event: HookEventName;
  label: string;
  help: string;
  definitions: SavedDefinition[];
  agents: HookAgentOption[];
  agencies: Array<{ id: string; name: string }>;
  scripts: Array<{ id: string; name: string; permission: string; cwd: string }>;
  tools: Array<{ id: string; name: string }>;
  mcps: Array<{ id: string; name: string; tools: string[] }>;
  projectId: string | null;
  onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>;
  reload: () => Promise<SavedDefinition[] | undefined>;
};

function HookEventLane(props: HookEventLaneProps) {
  const [adding, setAdding] = useState(false);
  const [savedOwner, setSavedOwner] = useState<HookOwner | null>(null);
  // Everything renders open: no collapse toggle, no intermediate "Configure" step.
  // An event with no rules shows the editor straight away; existing rules render inline.
  const showNewEditor = adding || props.definitions.length === 0;
  return (
    <div className="lk-scoped-hooks__phase-content" data-hook-event={props.event}>
      {props.definitions.map((definition, index) => (
        <HookRuleEditor
          key={`${definition.id}:${definition.revision}`}
          {...props}
          saved={definition}
          ruleIndex={index + 1}
          onSaved={() => setSavedOwner(props.owner)}
        />
      ))}
      {showNewEditor ? (
        <HookRuleEditor
          key="new"
          {...props}
          saved={null}
          ruleIndex={props.definitions.length + 1}
          onCreated={() => setAdding(false)}
          onSaved={() => setSavedOwner(props.owner)}
        />
      ) : null}
      {!showNewEditor && props.definitions.length ? (
        <button type="button" className="lk-scoped-hooks__add-rule" onClick={() => setAdding(true)}>
          {uiText('hooks.scope.addAnotherAction')}
        </button>
      ) : null}
      {savedOwner ? (
        <output className="lk-scoped-hooks__saved-pill" aria-label={uiText('hooks.scope.savedOwner')}>
          {savedOwner.type}:{savedOwner.id}
        </output>
      ) : null}
    </div>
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
  ruleIndex,
  onCreated,
  onSaved,
}: HookEventLaneProps & {
  saved: SavedDefinition | null;
  ruleIndex: number;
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
      if (caught instanceof HookDraftValidationError) {
        setDiagnostics(caught.diagnostics);
        setError(uiText('hooks.scope.validationFailed'));
      } else if (caught instanceof ZodError) {
        setDiagnostics(Object.fromEntries(caught.issues.map((issue) => [issue.path.join('.'), issue.message])));
        setError(uiText('hooks.scope.validationFailed'));
      } else {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    } finally {
      setSaving(false);
    }
  };
  return (
    <HookRuleFields
      owner={owner}
      saved={saved}
      ruleIndex={ruleIndex}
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
  ruleIndex,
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
  ruleIndex: number;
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
      <div className="lk-scoped-hooks__rule-meta">
        <span className="lk-scoped-hooks__rule-title">{saved ? `Regra #${ruleIndex}` : 'Nova regra'}</span>
        <div className="lk-scoped-hooks__rule-badges">
          {saved ? (
            <>
              <EditorialBadge tone={saved.enabled ? 'ok' : 'warn'}>{saved.enabled ? 'Ativa' : 'Desativada'}</EditorialBadge>
              <EditorialBadge mono>{uiText('hooks.scoped.revision', { revision: saved.revision })}</EditorialBadge>
            </>
          ) : (
            <EditorialBadge tone="neutral">{uiText('hooks.scoped.draft')}</EditorialBadge>
          )}
        </div>
      </div>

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
      <div className="lk-scoped-hooks__rule-footer">
        <button className="lk-scoped-hooks__save" type="button" disabled={saving} onClick={() => void save()}>
          {uiText('hooks.scope.save', { scope: owner.type })}
        </button>
      </div>
      <ScopeFeedback error={error} savedOwner={null} />
    </div>
  );
}

function ScopeHeader({ owner, inheritedScopes, ownedCount }: { owner: HookOwner; inheritedScopes: HookScope[]; ownedCount: number }) {
  return (
    <div className="lk-scoped-hooks__scope-header">
      <header className="lk-scoped-hooks__scope-heading">
        <div className="lk-scoped-hooks__scope-title-row">
          <h3>
            {uiText('hooks.scope.title', {
              scope: owner.type[0].toUpperCase() + owner.type.slice(1),
            })}
          </h3>
          <div className="lk-scoped-hooks__scope-badges">
            <EditorialBadge tone="accent">{owner.type}</EditorialBadge>
            {ownedCount ? <EditorialBadge tone="ok">{uiText('hooks.scope.ownedCount', { count: ownedCount })}</EditorialBadge> : null}
          </div>
        </div>
        <p>{scopeContext(owner.type)}</p>
      </header>
      {inheritedScopes.length ? (
        <p className="lk-scoped-hooks__inherited" data-inherited-hook-scopes>
          {uiText('hooks.scope.inherited', {
            scopes: inheritedScopes.join(' → '),
          })}
        </p>
      ) : null}
    </div>
  );
}

function ScopeFeedback({ error, savedOwner }: { error: string | null; savedOwner: HookOwner | null }) {
  return (
    <>
      {error ? (
        <p className="lk-scoped-hooks__error" role="alert">
          {error}
        </p>
      ) : null}
      {savedOwner ? (
        <output className="lk-scoped-hooks__saved-pill" aria-label={uiText('hooks.scope.savedOwner')}>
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
    enabled: action.enabled,
    order: action.order,
    condition: action.condition?.trim() ? HookConditionSchema.parse(parseHookCondition(action.condition)) : null,
    kind: action.kind,
  };
}

function agentActionConfig(action: HookActionEditorItem) {
  return {
    agent: { type: 'agent', id: action.reference },
    inputTemplate: action.promptTemplate ?? action.input,
    ...(action.engineSource ? { engineSource: action.engineSource } : {}),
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
  return action.failurePolicyConfig?.kind ? action.failurePolicyConfig : { kind: action.failurePolicy };
}
class HookDraftValidationError extends Error {
  constructor(readonly diagnostics: Record<string, string>) {
    super(uiText('hooks.scope.validationFailed'));
  }
}

function validatedAction(action: HookActionEditorItem, index: number) {
  if (action.kind === 'agent' && !action.reference.trim()) {
    throw new HookDraftValidationError({ [`actions.${index}.agent.id`]: uiText('hooks.editor.selectAgent') });
  }
  try {
    return {
      config: HookActionConfigSchema.parse(actionConfig(action)),
      failurePolicy: ActionFailurePolicySchema.parse(failurePolicy(action)),
      ...(action.parallel === true ? { parallel: true } : {}),
    };
  } catch (caught) {
    if (caught instanceof ZodError) {
      throw new HookDraftValidationError(
        Object.fromEntries(
          caught.issues.map((issue) => {
            const field = issue.path.join('.');
            const message =
              issue.code === 'invalid_format' && issue.format === 'uuid'
                ? `Select a valid ${action.kind === 'mcp' ? 'MCP server' : action.kind}.`
                : `${field || action.kind}: ${issue.message}`;
            return [`actions.${index}.${field}`, message];
          }),
        ),
      );
    }
    if (caught instanceof SyntaxError || (caught instanceof Error && caught.message === 'HOOK_SCRIPT_INVALID_ARGUMENTS')) {
      throw new HookDraftValidationError({
        [`actions.${index}.input`]:
          action.kind === 'transform' ? 'Enter valid JSON configuration.' : 'Enter arguments as a JSON array of strings, for example ["--help"].',
      });
    }
    throw caught;
  }
}

export function toMutationDraft(owner: HookOwner, draft: HookDraft) {
  return {
    owner,
    event: draft.event,
    resolution: draft.resolution,
    enabled: draft.enabled,
    order: draft.order ?? 0,
    condition: draft.condition.trim() ? HookConditionSchema.parse(parseHookCondition(draft.condition)) : null,
    decisionPrelude: draft.decisionPrelude ?? null,
    actions: draft.actions.map(validatedAction),
  };
}
export function fromSavedDefinition(saved: SavedDefinition): HookDraft {
  return {
    event: saved.event,
    resolution: saved.resolution,
    enabled: saved.enabled,
    order: saved.order ?? 0,
    condition: saved.condition ? JSON.stringify(saved.condition, null, 2) : '',
    decisionPrelude: saved.decisionPrelude ?? null,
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
    parallel: action.parallel === true,
    reference: reference?.id ?? '',
    input: savedActionInput(kind, config),
    promptTemplate: savedPromptTemplate(kind, config),
    engineSource: kind === 'agent' && config.engineSource === 'conversation' ? 'conversation' : undefined,
    scriptArgs: savedScriptArgs(kind, config),
    timeoutMs: typeof config.timeoutMs === 'number' ? config.timeoutMs : undefined,
    outputLimit: typeof config.outputLimit === 'number' ? config.outputLimit : undefined,
    awaitResult: kind === 'agency' ? config.awaitResult !== false : undefined,
    memoryScope:
      (kind === 'agent' || kind === 'agency') && typeof config.memoryScope === 'string'
        ? (config.memoryScope as HookActionEditorItem['memoryScope'])
        : undefined,
    condition: config.condition ? JSON.stringify(config.condition) : '',
    failurePolicy: (action.failurePolicy.kind ?? 'stop') as HookActionEditorItem['failurePolicy'],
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
