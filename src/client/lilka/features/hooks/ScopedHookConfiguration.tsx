import { useEffect, useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ActionFailurePolicySchema, HookActionConfigSchema } from '@/server/shared/hooks';
import { emptyHookDraft, HookActionEditor, type HookActionEditorItem, type HookDraft } from './HookActionEditor';
import { HookExecutionInspection } from './inspection/HookExecutionInspection';

export type HookScope = 'user' | 'project' | 'agent';
export interface HookOwner {
  type: HookScope;
  id: string;
}
interface SavedDefinition {
  id: string;
  revision: number;
  boundary: HookDraft['boundary'];
  phase: HookDraft['phase'];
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
const EMPTY_ID = '00000000-0000-0000-0000-000000000000';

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
  const agents = agentsQuery?.data ?? [];
  const projectId =
    owner.type === 'project' ? owner.id : owner.type === 'agent' ? (agents.find((agent) => agent.id === owner.id)?.scopeProjectId ?? null) : null;
  const skillsQuery = trpc.skillRouter?.querySkills?.useQuery?.({
    projectId: projectId ?? undefined,
  });
  const agentOptions = useMemo(
    () =>
      agents.map((agent) => ({
        id: agent.id,
        name: agent.displayName ?? agent.name,
        engine: agent.executionSequence?.map((step) => String(step.name)).join(' → ') || String(agent.model?.name ?? '—'),
      })),
    [agents],
  );
  const scriptOptions = useMemo(
    () =>
      (skillsQuery?.data ?? [])
        .filter((skill) => !skill.originProjectId || skill.originProjectId === projectId)
        .flatMap((skill) => {
          const manifest = skill.files?.find((file) => file.path === 'manifest.json')?.content;
          if (!manifest) return [];
          try {
            const parsed = JSON.parse(manifest) as {
              scripts?: Array<{ name: string }>;
            };
            return (parsed.scripts ?? []).map((script) => ({
              id: `${skill.id}:${script.name}`,
              name: `${skill.name} / ${script.name}`,
              cwd: projectId ? 'project' : 'user',
              permission: 'registered Skill',
            }));
          } catch {
            return [];
          }
        }),
    [skillsQuery?.data, projectId],
  );
  return { projectId, agentOptions, scriptOptions };
}

export function ScopedHookConfiguration({
  owner,
  inheritedScopes = [],
  onPersist,
}: {
  owner: HookOwner;
  inheritedScopes?: HookScope[];
  onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>;
}) {
  const useHooksQuery = trpc.hookConfigurationRouter?.listHooks?.useQuery ?? (() => ({ data: undefined, refetch: async () => ({ data: undefined }) }));
  const query = useHooksQuery({ owner }, { enabled: !onPersist });
  const useCreateHook = trpc.hookConfigurationRouter?.createHook?.useMutation ?? (() => ({ mutateAsync: async () => undefined }));
  const useUpdateHook = trpc.hookConfigurationRouter?.updateHook?.useMutation ?? (() => ({ mutateAsync: async () => undefined }));
  const useValidate = trpc.hookConfigurationRouter?.validateHookDraft?.useMutation ?? (() => ({ mutateAsync: async () => ({ valid: true, diagnostics: [] }) }));
  const create = useCreateHook();
  const update = useUpdateHook();
  const validate = useValidate();
  const settingsQuery = trpc.userSettingsRouter?.queryUserSettings?.useQuery?.();
  const { projectId, agentOptions, scriptOptions } = useHookActionOptions(owner);
  const [draft, setDraft] = useState(emptyHookDraft);
  const [selected, setSelected] = useState<SavedDefinition | null>(null);
  const [savedOwner, setSavedOwner] = useState<HookOwner | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const first = (query.data as SavedDefinition[] | undefined)?.[0];
    if (!first) return;
    setSelected(first);
    setDraft(fromSavedDefinition(first));
  }, [query.data]);
  const userId = owner.type === 'user' ? owner.id : settingsQuery?.data?.id;
  const owners =
    userId && (owner.type !== 'agent' || projectId)
      ? {
          user: userId,
          project: projectId ?? EMPTY_ID,
          agent: owner.type === 'agent' ? owner.id : EMPTY_ID,
        }
      : null;
  const usePreview = trpc.hookConfigurationRouter?.previewEffectiveHooks?.useQuery ?? (() => ({ data: undefined, refetch: async () => undefined }));
  const preview = usePreview(
    {
      owners: owners ?? { user: EMPTY_ID, project: EMPTY_ID, agent: EMPTY_ID },
      event: { boundary: draft.boundary, phase: draft.phase },
      metadata: {},
    },
    { enabled: Boolean(owners && !onPersist) },
  );
  const save = async () => {
    setError(null);
    setDiagnostics({});
    setSaving(true);
    try {
      if (onPersist) await onPersist(owner, draft);
      else {
        const mutationDraft = toMutationDraft(owner, draft);
        const checked = await validate.mutateAsync({
          draft: mutationDraft,
        } as never);
        if (!checked.valid) {
          setDiagnostics(
            Object.fromEntries(
              checked.diagnostics.map((item) => [
                item.path.startsWith('actions.') ? item.path : /^\d/.test(item.path) ? `actions.${item.path}` : item.path,
                item.code,
              ]),
            ),
          );
          throw new Error(uiText('hooks.scope.validationFailed'));
        }
        if (selected)
          await update.mutateAsync({
            id: selected.id,
            expectedRevision: selected.revision,
            draft: mutationDraft,
          } as never);
        else await create.mutateAsync({ draft: mutationDraft } as never);
        const reloaded = await query.refetch();
        const saved =
          (reloaded.data as SavedDefinition[] | undefined)?.find((definition) => definition.id === selected?.id) ??
          (reloaded.data as SavedDefinition[] | undefined)?.[0];
        if (!saved) throw new Error(uiText('hooks.scope.reloadFailed'));
        setSelected(saved);
        setDraft(fromSavedDefinition(saved));
        await preview.refetch();
      }
      setSavedOwner(owner);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };
  return (
    <section aria-label={uiText('hooks.scope.configuration', { scope: owner.type })} data-hook-scope={owner.type}>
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
      {query.data?.length ? <p>{uiText('hooks.scope.ownedCount', { count: query.data.length })}</p> : null}
      <HookActionEditor
        key={selected ? `${selected.id}:${selected.revision}` : 'new'}
        initial={draft}
        onChange={setDraft}
        diagnostics={diagnostics}
        agents={agentOptions}
        scripts={scriptOptions}
      />
      <button type="button" disabled={saving} onClick={() => void save()}>
        {uiText('hooks.scope.save', { scope: owner.type })}
      </button>
      {error ? <p role="alert">{error}</p> : null}
      {savedOwner ? (
        <output aria-label={uiText('hooks.scope.savedOwner')}>
          {savedOwner.type}:{savedOwner.id}
        </output>
      ) : null}
      {preview.data ? (
        <section aria-label={uiText('hooks.scope.preview')}>
          <p>
            {preview.data.resolution.mode} · {preview.data.resolution.winnerId ?? '—'} ·{' '}
            {preview.data.resolution.disabled ? uiText('hooks.scope.disabledOverride') : ''}
          </p>
          <ol>
            {preview.data.definitions.map((definition) => (
              <li key={safePlanDefinition(definition)}>{safePlanDefinition(definition)}</li>
            ))}
          </ol>
        </section>
      ) : null}
      {projectId ? <HookExecutionInspection projectId={projectId} /> : null}
    </section>
  );
}

function safePlanDefinition(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const definition = value as {
    id?: string;
    ownerType?: string;
    order?: number;
    actions?: Array<{ id?: string }>;
  };
  return `${definition.ownerType ?? ''} · ${definition.id ?? ''} · ${definition.order ?? 0} · ${(definition.actions ?? []).map((action) => action.id ?? '').join(', ')}`;
}

function parseCondition(value: string): unknown {
  return value.trim() ? JSON.parse(value) : null;
}
function parseArgs(value: string): string[] {
  const parsed = JSON.parse(value);
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === 'string')) throw new Error('HOOK_SCRIPT_INVALID_ARGUMENTS');
  return parsed;
}
function actionConfig(action: HookActionEditorItem) {
  const base = {
    id: action.id,
    enabled: action.enabled,
    order: action.order,
    condition: parseCondition(action.condition ?? ''),
    kind: action.kind,
  };
  const previous = action.config ?? {};
  switch (action.kind) {
    case 'agent':
      return {
        ...previous,
        ...base,
        agent: { type: 'agent', id: action.reference },
        inputTemplate: action.promptTemplate ?? action.input,
        timeoutMs: action.timeoutMs ?? 30_000,
      };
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
      return {
        ...previous,
        ...base,
        server: { type: 'mcp', id: action.reference },
        toolName: previous.toolName ?? '',
        inputTemplate: action.input,
      };
    case 'retrieval':
      return {
        ...previous,
        ...base,
        source: { type: 'retrieval', id: action.reference },
        queryTemplate: action.input,
        limit: previous.limit ?? 10,
      };
    case 'transform':
      return {
        ...previous,
        ...base,
        transform: { type: 'transform', id: action.reference },
        config: action.input ? JSON.parse(action.input) : (previous.config ?? {}),
      };
  }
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
    event: { boundary: draft.boundary, phase: draft.phase },
    resolution: draft.resolution,
    enabled: draft.enabled,
    order: 0,
    condition: parseCondition(draft.condition),
    actions: draft.actions.map((action) => ({
      config: HookActionConfigSchema.parse(actionConfig(action)),
      failurePolicy: ActionFailurePolicySchema.parse(failurePolicy(action)),
    })),
  };
}
function fromSavedDefinition(saved: SavedDefinition): HookDraft {
  return {
    boundary: saved.boundary,
    phase: saved.phase,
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
    promptTemplate: kind === 'agent' ? String(config.inputTemplate ?? '') : undefined,
    scriptArgs: kind === 'script' ? JSON.stringify(config.args ?? []) : undefined,
    timeoutMs: typeof config.timeoutMs === 'number' ? config.timeoutMs : undefined,
    outputLimit: typeof config.outputLimit === 'number' ? config.outputLimit : undefined,
    condition: config.condition ? JSON.stringify(config.condition) : '',
    failurePolicy: String(action.failurePolicy.kind) as HookActionEditorItem['failurePolicy'],
    failurePolicyConfig: action.failurePolicy,
    config,
  };
}

function savedActionReference(config: Record<string, unknown>): { id?: string } | undefined {
  return (config.agent ?? config.script ?? config.tool ?? config.server ?? config.source ?? config.transform) as { id?: string } | undefined;
}

function savedActionInput(kind: HookActionEditorItem['kind'], config: Record<string, unknown>): string {
  if (kind === 'tool' || kind === 'mcp') return String(config.inputTemplate ?? '');
  if (kind === 'retrieval') return String(config.queryTemplate ?? '');
  if (kind === 'command') return JSON.stringify(config.argv ?? []);
  if (kind === 'transform') return JSON.stringify(config.config ?? {});
  return '';
}
