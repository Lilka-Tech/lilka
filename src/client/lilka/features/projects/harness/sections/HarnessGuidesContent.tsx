import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog/ConfirmDialog';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../../contexts/ActiveProjectContext';

type Guide = {
  id: string;
  name: string;
  description: string;
  kind: string;
  sourceType: 'workspace-file' | 'managed';
  sourcePath: string | null;
  managedContent: string | null;
  loading: 'always' | 'on-match' | 'on-demand';
  audience: 'all-project-agents' | 'selected-agents';
  isActive: boolean;
  isProtected: boolean;
  available: boolean;
  estimatedTokens: number;
  version: number;
  contentHash: string;
  matchers: { intents: string[]; paths: string[]; tools: string[] };
  bindings: Array<{ id: string; agentId: string; alwaysLoadForAgent: boolean }>;
  revisions: Array<{
    version: number;
    contentHash: string;
    snapshot: {
      loading: Guide['loading'];
      matchers: Guide['matchers'];
      audience?: Guide['audience'];
      isActive: boolean;
      bindings: Array<{ agentId: string; mode: string }>;
    } | null;
    createdAt: string;
  }>;
};
type GuideType = { id: string; slug: string; displayName: string; description: string; reserved: boolean };

const field: CSSProperties = {
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '8px 10px',
  fontSize: 12,
};
type GuideDraft = {
  name: string;
  description: string;
  kind: string;
  sourceType: 'workspace-file' | 'managed';
  sourcePath: string;
  managedContent: string;
  loading: 'always' | 'on-match' | 'on-demand';
  audience: 'all-project-agents' | 'selected-agents';
  isActive: boolean;
  intents: string;
  paths: string;
  tools: string;
};
const emptyDraft: GuideDraft = {
  name: '',
  description: '',
  kind: 'reference',
  sourceType: 'managed',
  sourcePath: '',
  managedContent: '',
  loading: 'on-demand',
  audience: 'all-project-agents',
  isActive: true,
  intents: '',
  paths: '',
  tools: '',
};

type Toast = { showSuccess: (message: string) => void; showInfo: (message: string) => void; showError: (message: string) => void };

export function HarnessGuidesContent({ toast }: { toast: Toast }) {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const utils = trpc.useUtils();
  const query = trpc.guideRouter.listGuides.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const typesQuery = trpc.guideRouter.listGuideTypes.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const draftStorageKey = `lilka:guide-draft:${projectId}`;
  const viewStorageKey = `lilka:guide-view:${projectId}`;
  const initialView = readSessionValue<{ selectedId: string | null; filter: { kind: string; sourceType: string; loading: string; state: string } }>(
    viewStorageKey,
  );
  const [selectedId, setSelectedId] = useState<string | null>(initialView?.selectedId ?? null);
  const [draft, setDraft] = useState<GuideDraft>(() => readSessionValue<GuideDraft>(draftStorageKey) ?? emptyDraft);
  const [filter, setFilter] = useState(initialView?.filter ?? { kind: '', sourceType: '', loading: '', state: '' });
  useEffect(() => {
    if (projectId && !selectedId) sessionStorage.setItem(draftStorageKey, JSON.stringify(draft));
  }, [draft, draftStorageKey, projectId, selectedId]);
  useEffect(() => {
    if (projectId) sessionStorage.setItem(viewStorageKey, JSON.stringify({ selectedId, filter }));
  }, [filter, projectId, selectedId, viewStorageKey]);
  const invalidate = () => utils.guideRouter.listGuides.invalidate({ projectId });
  const invalidateTypes = () => utils.guideRouter.listGuideTypes.invalidate({ projectId });
  const create = trpc.guideRouter.createGuide.useMutation({
    onSuccess: (guide) => {
      setDraft(emptyDraft);
      sessionStorage.removeItem(draftStorageKey);
      setSelectedId(guide.id);
      toast.showSuccess(`Guide “${guide.name}” created.`);
      void invalidate();
    },
    onError: (mutationError) => toast.showError(mutationError.message),
  });
  const update = trpc.guideRouter.updateGuide.useMutation({
    onSuccess: (guide) => {
      toast.showSuccess(`Guide “${guide.name}” saved.`);
      void invalidate();
    },
    onError: (mutationError) => toast.showError(mutationError.message),
  });
  const remove = trpc.guideRouter.deleteGuide.useMutation({
    onSuccess: () => {
      setSelectedId(null);
      toast.showSuccess('Guide deleted.');
      void invalidate();
    },
    onError: (mutationError) => toast.showError(mutationError.message),
  });
  const bind = trpc.guideRouter.bindGuide.useMutation({
    onSuccess: () => {
      toast.showSuccess('Agent binding saved.');
      void invalidate();
    },
    onError: (mutationError) => toast.showError(mutationError.message),
  });
  const unbind = trpc.guideRouter.unbindGuide.useMutation({
    onSuccess: () => {
      toast.showSuccess('Agent binding removed.');
      void invalidate();
    },
    onError: (mutationError) => toast.showError(mutationError.message),
  });
  const guides = (query.data ?? []) as Guide[];
  const guideTypes = (typesQuery.data ?? []) as GuideType[];
  const visibleGuides = guides.filter(
    (guide) =>
      (!filter.kind || guide.kind === filter.kind) &&
      (!filter.sourceType || guide.sourceType === filter.sourceType) &&
      (!filter.loading || guide.loading === filter.loading) &&
      (!filter.state || (filter.state === 'active' ? guide.isActive : !guide.isActive)),
  );
  const selected = useMemo(() => guides.find((guide) => guide.id === selectedId) ?? null, [guides, selectedId]);
  useEffect(() => {
    if (selected && !visibleGuides.some((guide) => guide.id === selected.id)) setSelectedId(null);
  }, [selected, visibleGuides]);
  const error = create.error ?? update.error ?? remove.error ?? query.error;

  return (
    <div data-guides-layout style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 0.8fr) minmax(0, 1.5fr)', gap: 12, minHeight: 0, minWidth: 0 }}>
      <style>{`@media (max-width: 720px) { [data-guides-layout] { grid-template-columns: minmax(0, 1fr) !important; } [data-guide-field-grid] { grid-template-columns: minmax(0, 1fr) !important; } }`}</style>
      <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', padding: 12 }}>
        <h2 style={{ margin: '0 0 4px', fontSize: 13 }}>Project Guides</h2>
        <p style={{ margin: '0 0 12px', color: 'var(--lk-fg-3)', fontSize: 11.5 }}>Instructions and reference material available to this project's agents.</p>
        <GuideTypeManager
          projectId={projectId}
          types={guideTypes}
          guides={guides}
          onChanged={() => {
            void invalidateTypes();
            void invalidate();
          }}
          toast={toast}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
          <GuideFilter
            label="Type"
            help={
              filter.kind
                ? guideTypes.find((type) => type.slug === filter.kind)?.description || `Stored under guides/${filter.kind}/.`
                : 'Organizes Guides into folders under guides/<type>/.'
            }
          >
            <select
              aria-label="Filter Guides by type"
              style={field}
              value={filter.kind}
              onChange={(event) => setFilter({ ...filter, kind: event.target.value })}
            >
              <option value="">Any type</option>
              {[...new Set(guides.map((guide) => guide.kind))].map((item) => (
                <option key={item} value={item}>
                  {labelForKind(item)}
                </option>
              ))}
            </select>
          </GuideFilter>
          <GuideFilter label="Source" help="Where the Guide content is maintained.">
            <select
              aria-label="Filter Guides by source"
              style={field}
              value={filter.sourceType}
              onChange={(event) => setFilter({ ...filter, sourceType: event.target.value })}
            >
              <option value="">Any source</option>
              <option value="managed">Managed — edited and stored by Lilka</option>
              <option value="workspace-file">Workspace file — read from an existing project file</option>
            </select>
          </GuideFilter>
          <GuideFilter label="Loading policy" help="Controls when the Guide enters an agent's context.">
            <select
              aria-label="Filter Guides by loading policy"
              style={field}
              value={filter.loading}
              onChange={(event) => setFilter({ ...filter, loading: event.target.value })}
            >
              <option value="">Any loading policy</option>
              <option value="always">Always — included in every applicable turn</option>
              <option value="on-match">On match — included when an intent, path, or tool matches</option>
              <option value="on-demand">On demand — available for the agent to request</option>
            </select>
          </GuideFilter>
          <GuideFilter label="State" help="Inactive Guides remain saved but are not available to agents.">
            <select
              aria-label="Filter Guides by state"
              style={field}
              value={filter.state}
              onChange={(event) => setFilter({ ...filter, state: event.target.value })}
            >
              <option value="">Any state</option>
              <option value="active">Active — available according to its loading policy</option>
              <option value="inactive">Inactive — saved but never loaded</option>
            </select>
          </GuideFilter>
        </div>
        {query.isLoading ? <InlineStatus compact>Loading Guides…</InlineStatus> : null}
        {!query.isLoading && !guides.length ? (
          <EmptyState icon="Book" title="No Guides" description="Create a managed Guide or attach a workspace file." />
        ) : null}
        <div style={{ display: 'grid', gap: 6 }}>
          {visibleGuides.map((guide) => (
            <button
              key={guide.id}
              type="button"
              onClick={() => setSelectedId(guide.id)}
              style={{ ...field, textAlign: 'left', cursor: 'pointer', outline: selectedId === guide.id ? '2px solid var(--lk-accent)' : 'none' }}
            >
              <strong>{guide.name}</strong>
              <div style={{ color: 'var(--lk-fg-3)', marginTop: 3 }}>
                {labelForKind(guide.kind)} · {labelForLoading(guide.loading)} · ~{guide.estimatedTokens} tokens
              </div>
              {!guide.available ? <div style={{ color: 'var(--lk-danger)', marginTop: 3 }}>Source unavailable</div> : null}
            </button>
          ))}
        </div>
      </section>
      <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', padding: 14, overflow: 'auto' }}>
        {error ? <InlineStatus tone="error">{error.message}</InlineStatus> : null}
        {selected ? (
          <GuideEditor
            key={selected.id}
            guide={selected}
            projectId={projectId}
            agents={(agentsQuery.data ?? []) as Array<{ id: string; name: string }>}
            pending={update.isPending || remove.isPending || bind.isPending || unbind.isPending}
            guideTypes={guideTypes}
            onSave={(patch) => update.mutate({ id: selected.id, projectId, ...patch } as never)}
            onDelete={() => remove.mutate({ id: selected.id, projectId })}
            onBind={(agentId, alwaysLoadForAgent) => bind.mutate({ projectId, guideId: selected.id, agentId, alwaysLoadForAgent })}
            onUnbind={(agentId) => unbind.mutate({ projectId, guideId: selected.id, agentId })}
          />
        ) : (
          <GuideForm
            value={draft}
            onChange={setDraft}
            submitLabel="Create Guide"
            pending={create.isPending}
            guideTypes={guideTypes}
            onSubmit={() =>
              create.mutate({
                projectId,
                ...draft,
                sourcePath: draft.sourceType === 'workspace-file' ? draft.sourcePath : null,
                managedContent: draft.sourceType === 'managed' ? draft.managedContent : null,
                audience: draft.audience,
                isPublic: draft.audience === 'all-project-agents',
                isActive: draft.isActive,
                matchers: { intents: split(draft.intents), paths: split(draft.paths), tools: split(draft.tools) },
              } as never)
            }
          />
        )}
      </section>
    </div>
  );
}

function GuideFilter({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <fieldset style={{ display: 'grid', gap: 4, minWidth: 0, margin: 0, padding: 0, border: 0 }}>
      <legend style={{ padding: 0, fontSize: 11.5, fontWeight: 650 }}>{label}</legend>
      {children}
      <small style={{ color: 'var(--lk-fg-3)', fontSize: 10.5, lineHeight: 1.35 }}>{help}</small>
    </fieldset>
  );
}

function GuideEditor({
  guide,
  projectId: _projectId,
  agents,
  pending,
  guideTypes,
  onSave,
  onDelete,
  onBind,
  onUnbind,
}: {
  guide: Guide;
  projectId: string;
  agents: Array<{ id: string; name: string }>;
  pending: boolean;
  guideTypes: GuideType[];
  onSave: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
  onBind: (agentId: string, alwaysLoadForAgent: boolean) => void;
  onUnbind: (agentId: string) => void;
}) {
  const [value, setValue] = useState({
    name: guide.name,
    description: guide.description,
    kind: guide.kind,
    sourceType: guide.sourceType,
    sourcePath: guide.sourcePath ?? '',
    managedContent: guide.managedContent ?? '',
    loading: guide.loading,
    audience: guide.audience,
    isActive: guide.isActive,
    intents: guide.matchers.intents.join(', '),
    paths: guide.matchers.paths.join(', '),
    tools: guide.matchers.tools.join(', '),
  });
  if (guide.isProtected)
    return (
      <div>
        <h2 style={{ marginTop: 0 }}>{guide.name}</h2>
        <p>
          This protected Guide is synchronized from <code>{guide.sourcePath}</code>. Edit the workspace file to change it.
        </p>
        <p style={{ color: 'var(--lk-fg-3)' }}>
          Version {guide.version} · {guide.contentHash.slice(0, 12)} · ~{guide.estimatedTokens} tokens
        </p>
      </div>
    );
  return (
    <>
      <GuideForm
        value={value}
        onChange={setValue}
        submitLabel="Save Guide"
        pending={pending}
        guideTypes={guideTypes}
        onSubmit={() => onSave({ ...value, matchers: { intents: split(value.intents), paths: split(value.paths), tools: split(value.tools) } })}
        onDelete={onDelete}
      />
      <p style={{ color: 'var(--lk-fg-3)', fontSize: 11.5 }}>
        Current revision: version {guide.version} · hash {guide.contentHash.slice(0, 12)} · ~{guide.estimatedTokens} tokens
      </p>
      {guide.revisions.length ? (
        <details>
          <summary>Revision history</summary>
          <ul>
            {guide.revisions.map((revision) => (
              <li key={revision.version}>
                v{revision.version} · {revision.contentHash.slice(0, 12)} · {new Date(revision.createdAt).toLocaleString()}
                {revision.snapshot ? (
                  <div style={{ color: 'var(--lk-fg-3)', fontSize: 11 }}>
                    {labelForLoading(revision.snapshot.loading)} · {revision.snapshot.isActive ? 'Active' : 'Inactive'} · {revision.snapshot.bindings.length}{' '}
                    agent binding(s)
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div style={{ marginTop: 18, borderTop: '1px solid var(--lk-border)', paddingTop: 12 }}>
        <strong>Agent bindings</strong>
        <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
          {agents.map((agent) => {
            const binding = guide.bindings.find((item) => item.agentId === agent.id);
            return (
              <div key={agent.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>{agent.name}</span>
                {binding ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <label>
                      <input type="checkbox" checked={binding.alwaysLoadForAgent} onChange={(event) => onBind(agent.id, event.target.checked)} /> Always load
                    </label>
                    <Button size="sm" disabled={pending} onClick={() => onUnbind(agent.id)}>
                      Remove
                    </Button>
                  </div>
                ) : (
                  <Button size="sm" disabled={pending} onClick={() => onBind(agent.id, false)}>
                    Add to audience
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

const split = (value: string) =>
  value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);

function GuideForm({
  value,
  onChange,
  submitLabel,
  pending,
  guideTypes,
  onSubmit,
  onDelete,
}: {
  value: GuideDraft;
  onChange: (value: GuideDraft) => void;
  submitLabel: string;
  pending: boolean;
  guideTypes: GuideType[];
  onSubmit: () => void;
  onDelete?: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const validationError = validateDraft(value);
  const showValidationError = Boolean(
    value.name || value.sourcePath || value.managedContent || value.sourceType === 'workspace-file' || value.loading === 'on-match',
  );
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <label>
        Name
        <input
          style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
          value={value.name}
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </label>
      <label>
        Description
        <input
          style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
          value={value.description}
          onChange={(e) => onChange({ ...value, description: e.target.value })}
        />
      </label>
      <div data-guide-field-grid style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        <label>
          Type
          <select
            style={{ ...field, display: 'block', width: '100%', marginTop: 4 }}
            value={value.kind}
            onChange={(e) => onChange({ ...value, kind: e.target.value })}
          >
            {!guideTypes.some((type) => type.slug === value.kind) ? <option value={value.kind}>{labelForKind(value.kind)}</option> : null}
            {guideTypes
              .filter((type) => !type.reserved)
              .map((type) => (
                <option key={type.id} value={type.slug}>
                  {type.displayName}
                </option>
              ))}
          </select>
        </label>
        <label>
          Source
          <select
            style={{ ...field, display: 'block', width: '100%', marginTop: 4 }}
            value={value.sourceType}
            onChange={(e) => onChange({ ...value, sourceType: e.target.value as GuideDraft['sourceType'] })}
          >
            <option value="managed">Managed</option>
            <option value="workspace-file">Workspace file</option>
          </select>
        </label>
        <label>
          Loading
          <select
            style={{ ...field, display: 'block', width: '100%', marginTop: 4 }}
            value={value.loading}
            onChange={(e) => onChange({ ...value, loading: e.target.value as GuideDraft['loading'] })}
          >
            <option value="always">Always</option>
            <option value="on-match">On match</option>
            <option value="on-demand">On demand</option>
          </select>
        </label>
      </div>
      {value.sourceType === 'workspace-file' ? (
        <label>
          Workspace path
          <input
            style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
            value={value.sourcePath}
            onChange={(e) => onChange({ ...value, sourcePath: e.target.value })}
            placeholder="docs/spec.md"
          />
        </label>
      ) : (
        <label>
          Markdown
          <textarea
            style={{ ...field, display: 'block', width: '100%', minHeight: 260, boxSizing: 'border-box', marginTop: 4, fontFamily: 'var(--lk-font-mono)' }}
            value={value.managedContent}
            onChange={(e) => onChange({ ...value, managedContent: e.target.value })}
          />
        </label>
      )}
      {value.loading === 'on-match' ? (
        <div data-guide-field-grid style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          <label>
            Intents
            <input
              style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
              value={value.intents ?? ''}
              onChange={(e) => onChange({ ...value, intents: e.target.value })}
              placeholder="deploy, rollback"
            />
            <small style={{ color: 'var(--lk-fg-3)' }}>Comma or line separated terms.</small>
          </label>
          <label>
            Path globs
            <input
              style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
              value={value.paths ?? ''}
              onChange={(e) => onChange({ ...value, paths: e.target.value })}
              placeholder="infra/**"
            />
            <small style={{ color: 'var(--lk-fg-3)' }}>Workspace-relative globs only.</small>
          </label>
          <label>
            Tools
            <input
              style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
              value={value.tools ?? ''}
              onChange={(e) => onChange({ ...value, tools: e.target.value })}
              placeholder="deploy_service"
            />
            <small style={{ color: 'var(--lk-fg-3)' }}>Exact tool names, comma or line separated.</small>
          </label>
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 16 }}>
        <label>
          Audience{' '}
          <select style={field} value={value.audience} onChange={(event) => onChange({ ...value, audience: event.target.value as GuideDraft['audience'] })}>
            <option value="all-project-agents">All project agents</option>
            <option value="selected-agents">Selected agents</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={value.isActive} onChange={(event) => onChange({ ...value, isActive: event.target.checked })} /> Active
        </label>
      </div>
      {validationError && showValidationError ? (
        <InlineStatus tone="error" compact>
          {validationError}
        </InlineStatus>
      ) : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button size="sm" disabled={pending || Boolean(validationError)} onClick={onSubmit}>
          {submitLabel}
        </Button>
        {onDelete ? (
          <Button size="sm" disabled={pending} onClick={() => setConfirmDelete(true)}>
            Delete
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        isOpen={confirmDelete}
        title="Delete Guide?"
        message={`“${value.name}” and its revision history will be permanently deleted.`}
        confirmLabel="Delete Guide"
        isPending={pending}
        onConfirm={() => {
          setConfirmDelete(false);
          onDelete?.();
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

function GuideTypeManager({
  projectId,
  types,
  guides,
  onChanged,
  toast,
}: {
  projectId: string;
  types: GuideType[];
  guides: Guide[];
  onChanged: () => void;
  toast: Toast;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<GuideType | null>(null);
  const [slug, setSlug] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [description, setDescription] = useState('');
  const reset = () => {
    setFormOpen(false);
    setEditing(null);
    setSlug('');
    setDisplayName('');
    setDescription('');
  };
  const create = trpc.guideRouter.createGuideType.useMutation({
    onSuccess: () => {
      toast.showSuccess('Guide type created.');
      reset();
      onChanged();
    },
    onError: (error) => toast.showError(error.message),
  });
  const rename = trpc.guideRouter.renameGuideType.useMutation({
    onSuccess: () => {
      toast.showSuccess('Guide type saved.');
      reset();
      onChanged();
    },
    onError: (error) => toast.showError(error.message),
  });
  const remove = trpc.guideRouter.deleteGuideType.useMutation({
    onSuccess: () => {
      toast.showSuccess('Guide type deleted.');
      reset();
      onChanged();
    },
    onError: (error) => toast.showError(error.message),
  });
  const normalized = slug.trim().toLocaleLowerCase();
  const valid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized) && Boolean(displayName.trim());
  const pending = create.isPending || rename.isPending || remove.isPending;
  return (
    <section style={{ marginBottom: 14, paddingBottom: 14, borderBottom: '1px solid var(--lk-border)' }} aria-labelledby="guide-types-title">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div>
          <h3 id="guide-types-title" style={{ margin: 0, fontSize: 12.5 }}>
            Guide types
          </h3>
          <p style={{ margin: '3px 0 0', color: 'var(--lk-fg-3)', fontSize: 10.5, lineHeight: 1.4 }}>
            Organize Guides by purpose. Each type maps to a folder in <code>guides/&lt;type&gt;/</code>.
          </p>
        </div>
        <Button
          size="sm"
          disabled={pending || formOpen}
          onClick={() => {
            reset();
            setFormOpen(true);
          }}
        >
          New Guide type
        </Button>
      </div>
      <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
        {types
          .filter((type) => !type.reserved)
          .map((type) => (
            <div key={type.id} style={{ ...field, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'center', gap: 8 }}>
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: 'block' }}>{type.displayName}</strong>
                <small style={{ display: 'block', color: 'var(--lk-fg-3)', marginTop: 2 }}>
                  <code>guides/{type.slug}/</code>
                  {type.description ? ` · ${type.description}` : ''}
                </small>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <Button
                  size="sm"
                  disabled={pending}
                  onClick={() => {
                    setFormOpen(true);
                    setEditing(type);
                    setSlug(type.slug);
                    setDisplayName(type.displayName);
                    setDescription(type.description);
                  }}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  disabled={pending || guides.some((guide) => guide.kind === type.slug)}
                  onClick={() => remove.mutate({ projectId, slug: type.slug })}
                >
                  Delete
                </Button>
              </div>
            </div>
          ))}
        {!types.some((type) => !type.reserved) && !formOpen ? (
          <p style={{ margin: 0, color: 'var(--lk-fg-3)', fontSize: 10.5 }}>No custom Guide types yet.</p>
        ) : null}
        {formOpen ? (
          <div
            style={{ display: 'grid', gap: 8, marginTop: 4, padding: 10, border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-bg-2)' }}
          >
            <strong style={{ fontSize: 12 }}>{editing ? `Edit Guide type “${editing.displayName}”` : 'Create a Guide type'}</strong>
            <label style={{ fontSize: 10.5 }}>
              Type name
              <input
                aria-label="Guide type name"
                style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Runbooks"
              />
            </label>
            <label style={{ fontSize: 10.5 }}>
              Folder name
              <input
                aria-label="Guide type folder name"
                style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                placeholder="runbooks"
              />
              <small style={{ display: 'block', color: 'var(--lk-fg-3)', marginTop: 3 }}>
                Lowercase words separated by hyphens. Saved at <code>guides/{normalized || '<type>'}/</code>.
              </small>
            </label>
            <label style={{ fontSize: 10.5 }}>
              Description
              <input
                aria-label="Guide type description"
                style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Operational procedures and incident response"
              />
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button
                size="sm"
                disabled={pending || !valid}
                onClick={() =>
                  editing
                    ? rename.mutate({ projectId, slug: editing.slug, nextSlug: normalized, displayName: displayName.trim(), description })
                    : create.mutate({ projectId, slug: normalized, displayName: displayName.trim(), description })
                }
              >
                {editing ? 'Save Guide type' : 'Create Guide type'}
              </Button>
              <Button size="sm" disabled={pending} onClick={reset}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function validateDraft(value: GuideDraft): string | null {
  if (!value.name.trim()) return 'Name is required.';
  if (value.sourceType === 'workspace-file' && !value.sourcePath.trim()) return 'Workspace path is required.';
  if (value.sourceType === 'managed' && !value.managedContent.trim()) return 'Markdown content is required.';
  const paths = split(value.paths);
  if (paths.some((path) => path.startsWith('/') || path.split(/[\\/]+/).includes('..'))) return 'Path globs must stay relative to the project workspace.';
  if (value.loading === 'on-match' && ![...split(value.intents), ...paths, ...split(value.tools)].length) {
    return 'Add at least one intent, path glob, or tool matcher.';
  }
  return null;
}

function labelForKind(value: string): string {
  return (
    {
      'project-instructions': 'Project instructions',
      sdd: 'SDD',
      specification: 'Specification',
      architecture: 'Architecture',
      runbook: 'Runbook',
      conventions: 'Conventions',
      reference: 'Reference',
    }[value] ?? value
  );
}

function labelForLoading(value: Guide['loading']): string {
  return { always: 'Always', 'on-match': 'On match', 'on-demand': 'On demand' }[value];
}

function readSessionValue<T>(key: string): T | null {
  if (!key || typeof sessionStorage === 'undefined') return null;
  try {
    const value = sessionStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    sessionStorage.removeItem(key);
    return null;
  }
}
