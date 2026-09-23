import { useMemo, useState } from 'react';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { ActionFailurePolicySchema, HookActionConfigSchema } from '@/server/shared/hooks';
import { emptyHookDraft, HookActionEditor, type HookActionEditorItem, type HookDraft } from './HookActionEditor';
import './scoped-hooks.css';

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
  return { projectId, agentOptions, scriptOptions, toolOptions, mcpOptions };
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

function effectiveOwners(owner: HookOwner, settingsId: string | undefined, projectId: string | null) {
  const userId = owner.type === 'user' ? owner.id : settingsId;
  if (!userId || (owner.type === 'agent' && !projectId)) return null;
  return {
    user: userId,
    project: projectId ?? EMPTY_ID,
    agent: owner.type === 'agent' ? owner.id : EMPTY_ID,
  };
}

const HOOK_BOUNDARIES: Array<{
  id: HookDraft['boundary'];
  label: string;
  help: string;
}> = [
  {
    id: 'run',
    label: 'Execução do Agent',
    help: 'Uma vez por execução: antes de começar, depois de terminar, em erro ou cancelamento.',
  },
  {
    id: 'turn',
    label: 'Turno da conversa',
    help: 'A cada interação do Agent com a conversa; pode acontecer várias vezes na mesma execução.',
  },
  {
    id: 'context',
    label: 'Preparação do contexto',
    help: 'Quando o contexto é preparado ou atualizado antes de chegar ao modelo.',
  },
  {
    id: 'model',
    label: 'Chamada ao modelo',
    help: 'Em cada chamada ao modelo de execução escolhido para o Agent.',
  },
  {
    id: 'tool',
    label: 'Chamada a uma Tool',
    help: 'Em cada uso de Tool autorizado pelo Agent, inclusive nos loops de System 1.',
  },
];
const HOOK_PHASES: Array<{
  id: HookDraft['phase'];
  label: string;
  help: string;
}> = [
  {
    id: 'before',
    label: 'Antes',
    help: 'A regra entra antes de começar esta etapa do ciclo de vida.',
  },
  {
    id: 'after',
    label: 'Depois',
    help: 'A regra entra depois que esta etapa conclui com sucesso.',
  },
  {
    id: 'error',
    label: 'Erro',
    help: 'A regra entra quando esta etapa falha.',
  },
  {
    id: 'cancel',
    label: 'Cancelamento',
    help: 'A regra entra quando esta etapa é cancelada.',
  },
];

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
  const [selectedBoundary, setSelectedBoundary] = useState<HookDraft['boundary']>('run');
  const { query } = useScopedHookQueries(owner, onPersist);
  const { projectId, agentOptions, scriptOptions, toolOptions, mcpOptions } = useHookActionOptions(owner);
  const definitions = query.data as SavedDefinition[] | undefined;
  if (!onPersist && definitions === undefined) {
    return (
      <section className="lk-scoped-hooks" aria-label={uiText('hooks.scope.configuration', { scope: owner.type })} data-hook-scope={owner.type}>
        <ScopeHeader owner={owner} inheritedScopes={inheritedScopes} ownedCount={0} />
        <p role="status">{uiText('hooks.scope.loading')}</p>
      </section>
    );
  }
  return (
    <section aria-label={uiText('hooks.scope.configuration', { scope: owner.type })} data-hook-scope={owner.type} className="lk-scoped-hooks">
      <ScopeHeader owner={owner} inheritedScopes={inheritedScopes} ownedCount={definitions?.length ?? 0} />
      <nav className="lk-scoped-hooks__event-list" aria-label="Quando o Hook entra em ação">
        {HOOK_BOUNDARIES.map((boundary) => (
          <button
            type="button"
            key={boundary.id}
            aria-current={selectedBoundary === boundary.id ? 'page' : undefined}
            onClick={() => setSelectedBoundary(boundary.id)}
          >
            <strong>{boundary.label}</strong>
            <span>{(definitions ?? []).filter((definition) => definition.boundary === boundary.id).length} neste escopo</span>
          </button>
        ))}
      </nav>
      {HOOK_BOUNDARIES.filter((boundary) => boundary.id === selectedBoundary).map((boundary) => (
        <section className="lk-scoped-hooks__selected-event" key={boundary.id} data-hook-boundary={boundary.id}>
          <header>
            <h4>{boundary.label}</h4>
            <p>{boundary.help}</p>
          </header>
          <div className="lk-scoped-hooks__phases">
            {HOOK_PHASES.filter((phase) => boundary.id !== 'context' || phase.id !== 'cancel').map((phase) => (
              <HookPhaseLane
                key={phase.id}
                owner={owner}
                boundary={boundary.id}
                phase={phase.id}
                label={phase.label}
                help={phase.help}
                definitions={definitions?.filter((definition) => definition.boundary === boundary.id && definition.phase === phase.id) ?? []}
                agents={agentOptions}
                scripts={scriptOptions}
                tools={toolOptions}
                mcps={mcpOptions}
                projectId={projectId}
                onPersist={onPersist}
                reload={async () => (await query.refetch()).data as SavedDefinition[] | undefined}
              />
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}

type HookPhaseLaneProps = {
  owner: HookOwner;
  boundary: HookDraft['boundary'];
  phase: HookDraft['phase'];
  label: string;
  help: string;
  definitions: SavedDefinition[];
  agents: Array<{ id: string; name: string; engine: string }>;
  scripts: Array<{ id: string; name: string; permission: string; cwd: string }>;
  tools: Array<{ id: string; name: string }>;
  mcps: Array<{ id: string; name: string; tools: string[] }>;
  projectId: string | null;
  onPersist?: (owner: HookOwner, draft: HookDraft) => void | Promise<void>;
  reload: () => Promise<SavedDefinition[] | undefined>;
};

function HookPhaseLane(props: HookPhaseLaneProps) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [savedOwner, setSavedOwner] = useState<HookOwner | null>(null);
  const actionCount = props.definitions.reduce((total, definition) => total + definition.actions.length, 0);
  const disabledCount = props.definitions.filter((definition) => !definition.enabled).length;
  return (
    <section className="lk-scoped-hooks__phase" data-hook-phase={props.phase}>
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
            <details key={`${definition.id}:${definition.revision}`} className="lk-scoped-hooks__saved-rule">
              <summary>
                {definition.enabled ? 'Ativa' : 'Desativada'} · {definition.actions.length} ação(ões) ·{' '}
                {definition.resolution === 'compose' ? 'Adiciona às regras herdadas' : 'Substitui a regra herdada'}
              </summary>
              <HookRuleEditor {...props} saved={definition} onSaved={() => setSavedOwner(props.owner)} />
            </details>
          ))}
          {adding ? <HookRuleEditor key="new" {...props} saved={null} onCreated={() => setAdding(false)} onSaved={() => setSavedOwner(props.owner)} /> : null}
          {!adding ? (
            <button type="button" onClick={() => setAdding(true)}>
              {props.definitions.length ? 'Adicionar outra ação neste momento' : 'Configurar ação neste momento'}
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
  boundary,
  phase,
  agents,
  scripts,
  tools,
  mcps,
  projectId,
  onPersist,
  reload,
  saved,
  onCreated,
  onSaved,
}: HookPhaseLaneProps & {
  saved: SavedDefinition | null;
  onCreated?: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<HookDraft>(() => (saved ? fromSavedDefinition(saved) : { ...emptyHookDraft(), boundary, phase }));
  const [error, setError] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [sampleMetadata, setSampleMetadata] = useState('{}');
  const [previewResult, setPreviewResult] = useState<Awaited<ReturnType<typeof simulate.mutateAsync>> | null>(null);
  const { create, update, validate } = useScopedHookMutations();
  const simulate = trpc.hookConfigurationRouter.simulateHookDraft.useMutation();
  const settingsQuery = trpc.userSettingsRouter?.queryUserSettings?.useQuery?.();
  const testDraft = async () => {
    setError(null);
    setPreviewResult(null);
    try {
      const metadata = JSON.parse(sampleMetadata) as unknown;
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new Error('Informe um objeto JSON para o evento de teste.');
      const owners = effectiveOwners(owner, settingsQuery?.data ? (settingsQuery.data.activeAccountId ?? settingsQuery.data.id) : undefined, projectId);
      if (!owners || onPersist) throw new Error('Não foi possível identificar os escopos deste teste.');
      setPreviewResult(
        await simulate.mutateAsync({
          owners,
          event: { boundary, phase },
          metadata: metadata as Record<string, unknown>,
          draft: toMutationDraft(owner, { ...draft, boundary, phase }),
          replaceDefinitionId: saved?.id,
        }),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  };
  const save = async () => {
    setError(null);
    setDiagnostics({});
    setSaving(true);
    try {
      const result = await persistHookDraft({
        owner,
        draft: { ...draft, boundary, phase },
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
        setPreviewResult(null);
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
      boundary={boundary}
      phase={phase}
      saved={saved}
      draft={draft}
      setDraft={(next) => {
        setDraft(next);
        setPreviewResult(null);
      }}
      diagnostics={diagnostics}
      agents={agents}
      scripts={scripts}
      tools={tools}
      mcps={mcps}
      saving={saving}
      save={save}
      error={error}
      preview={previewResult}
      sampleMetadata={sampleMetadata}
      setSampleMetadata={(next) => {
        setSampleMetadata(next);
        setPreviewResult(null);
      }}
      testDraft={testDraft}
      testing={simulate.isPending}
    />
  );
}

function HookRuleFields({
  owner,
  boundary,
  phase,
  saved,
  draft,
  setDraft,
  diagnostics,
  agents,
  scripts,
  tools,
  mcps,
  saving,
  save,
  error,
  preview,
  sampleMetadata,
  setSampleMetadata,
  testDraft,
  testing,
}: {
  owner: HookOwner;
  boundary: HookDraft['boundary'];
  phase: HookDraft['phase'];
  saved: SavedDefinition | null;
  draft: HookDraft;
  setDraft: (draft: HookDraft) => void;
  diagnostics: Record<string, string>;
  agents: HookPhaseLaneProps['agents'];
  scripts: HookPhaseLaneProps['scripts'];
  tools: HookPhaseLaneProps['tools'];
  mcps: HookPhaseLaneProps['mcps'];
  saving: boolean;
  save: () => Promise<void>;
  error: string | null;
  preview: Awaited<ReturnType<ReturnType<typeof trpc.hookConfigurationRouter.simulateHookDraft.useMutation>['mutateAsync']>> | null;
  sampleMetadata: string;
  setSampleMetadata: (value: string) => void;
  testDraft: () => Promise<void>;
  testing: boolean;
}) {
  return (
    <div className="lk-scoped-hooks__rule" data-hook-definition-id={definitionId(saved)}>
      {saved ? (
        <p>
          {saved.resolution === 'compose' ? 'Compor' : 'Substituir'} · {saved.enabled ? 'Ativo' : 'Desativado'} · {saved.actions.length} ação(ões)
        </p>
      ) : (
        <p>
          Nova regra para {HOOK_BOUNDARIES.find((item) => item.id === boundary)?.label} · {HOOK_PHASES.find((item) => item.id === phase)?.label}
        </p>
      )}
      <HookActionEditor
        key={saved ? `${saved.id}:${saved.revision}` : 'new'}
        initial={draft}
        onChange={setDraft}
        diagnostics={diagnostics}
        agents={agents}
        scripts={scripts}
        tools={tools}
        mcps={mcps}
        lockedEvent={{ boundary, phase }}
      />
      <button className="lk-scoped-hooks__save" type="button" disabled={saving} onClick={() => void save()}>
        {uiText('hooks.scope.save', { scope: owner.type })}
      </button>
      <details className="lk-scoped-hooks__simulation">
        <summary>Testar sem executar ações</summary>
        <p>Mostra quais regras seriam selecionadas neste evento. Nenhuma ação será executada ou salva.</p>
        <label>
          Dados do evento (JSON, opcional)
          <textarea value={sampleMetadata} onChange={(event) => setSampleMetadata(event.target.value)} aria-label="Dados do evento de teste" />
        </label>
        <button type="button" onClick={() => void testDraft()} disabled={testing}>
          {testing ? 'Simulando…' : 'Simular plano efetivo'}
        </button>
      </details>
      <ScopeFeedback error={error} savedOwner={null} />
      <ScopePreview data={preview} />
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

function ScopePreview({
  data,
}: {
  data: Awaited<ReturnType<ReturnType<typeof trpc.hookConfigurationRouter.simulateHookDraft.useMutation>['mutateAsync']>> | null;
}) {
  if (!data) return null;
  const selectedActions = data.definitions.reduce<number>((count, definition) => {
    if (!definition || typeof definition !== 'object' || !('actions' in definition) || !Array.isArray(definition.actions)) return count;
    return count + definition.actions.filter((action: unknown) => action && typeof action === 'object' && 'applicable' in action && action.applicable).length;
  }, 0);
  const winner = data.definitions.find((definition) => planDefinitionId(definition) === data.resolution.winnerId);
  return (
    <section aria-label={uiText('hooks.scope.preview')}>
      <p>
        {data.resolution.disabled
          ? 'A substituição mais específica está desativada: nenhuma substituição herdada entra no lugar. Composições ainda podem atuar.'
          : data.resolution.winnerId
            ? `Substituição escolhida: ${safePlanDefinition(winner)}. Ela ocupa o lugar das substituições herdadas do mesmo evento.`
            : 'Nenhuma regra de substituição foi escolhida para este evento.'}
      </p>
      <p>
        {selectedActions
          ? `${selectedActions} ação(ões) aplicável(is) na ordem abaixo:`
          : 'Nenhuma ação será executada com estes dados. Adicione uma ação habilitada para produzir um efeito.'}
      </p>
      <ol>
        {data.definitions.map((definition, index) => (
          <li key={`${planDefinitionId(definition)}:${index}`}>
            {safePlanDefinition(definition)}
            {data.definitions.slice(0, index).some((earlier) => samePlanPosition(earlier, definition))
              ? ' · regras com a mesma ordem seguem um desempate estável'
              : ''}
          </li>
        ))}
      </ol>
    </section>
  );
}

function safePlanDefinition(value: unknown): string {
  if (!value || typeof value !== 'object') return '';
  const definition = value as {
    id?: string;
    ownerType?: string;
    order?: number;
    actions?: Array<{
      id?: string;
      applicable?: boolean;
      config?: { kind?: string };
    }>;
  };
  const owner = { user: 'Usuário', project: 'Projeto', agent: 'Agent' }[definition.ownerType as HookScope] ?? definition.ownerType;
  const actions = (definition.actions ?? []).map((action) => `${action.config?.kind ?? 'ação'}${action.applicable === false ? ' (não aplicável)' : ''}`);
  return `${owner} · ${actions.length ? actions.join(', ') : 'sem ações'} · ordem ${definition.order ?? 0}${definition.id === 'draft' ? ' · rascunho' : ''}`;
}

function samePlanPosition(left: unknown, right: unknown): boolean {
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
  const a = left as { ownerType?: unknown; order?: unknown };
  const b = right as { ownerType?: unknown; order?: unknown };
  return a.ownerType === b.ownerType && a.order === b.order;
}

function planDefinitionId(value: unknown): string {
  return value && typeof value === 'object' && 'id' in value ? String(value.id) : '';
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
  const base = actionBaseConfig(action);
  const previous = action.config ?? {};
  switch (action.kind) {
    case 'agent':
      return { ...previous, ...base, ...agentActionConfig(action) };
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
    condition: parseCondition(action.condition ?? ''),
    kind: action.kind,
  };
}

function agentActionConfig(action: HookActionEditorItem) {
  return {
    agent: { type: 'agent', id: action.reference },
    inputTemplate: action.promptTemplate ?? action.input,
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
  return {
    transform: { type: 'transform', id: action.reference },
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
    promptTemplate: savedPromptTemplate(kind, config),
    scriptArgs: savedScriptArgs(kind, config),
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
  if (['tool', 'mcp'].includes(kind)) return String(config.inputTemplate ?? '');
  if (kind === 'retrieval') return String(config.queryTemplate ?? '');
  if (kind === 'command') return JSON.stringify(config.argv ?? []);
  if (kind === 'transform') return JSON.stringify(config.config ?? {});
  return '';
}

function savedPromptTemplate(kind: HookActionEditorItem['kind'], config: Record<string, unknown>): string | undefined {
  return kind === 'agent' ? String(config.inputTemplate ?? '') : undefined;
}

function savedScriptArgs(kind: HookActionEditorItem['kind'], config: Record<string, unknown>): string | undefined {
  return kind === 'script' ? JSON.stringify(config.args ?? []) : undefined;
}
