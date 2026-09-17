import { type CSSProperties, useEffect, useMemo, useState } from 'react';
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
  loading: 'always' | 'required-on-match' | 'on-demand';
  isPublic: boolean;
  isActive: boolean;
  isProtected: boolean;
  available: boolean;
  estimatedTokens: number;
  version: number;
  contentHash: string;
  matchers: { intents: string[]; paths: string[]; tools: string[] };
  bindings: Array<{ id: string; agentId: string; mode: 'available' | 'required' }>;
  revisions: Array<{
    version: number;
    contentHash: string;
    snapshot: {
      loading: Guide['loading'];
      matchers: Guide['matchers'];
      isPublic: boolean;
      isActive: boolean;
      bindings: Array<{ agentId: string; mode: string }>;
    } | null;
    createdAt: string;
  }>;
};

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
  loading: 'always' | 'required-on-match' | 'on-demand';
  isPublic: boolean;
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
  isPublic: true,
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
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 10 }}>
          <select aria-label="Filter Guides by type" style={field} value={filter.kind} onChange={(event) => setFilter({ ...filter, kind: event.target.value })}>
            <option value="">All types</option>
            {['project-instructions', 'sdd', 'specification', 'architecture', 'runbook', 'conventions', 'reference'].map((item) => (
              <option key={item} value={item}>
                {labelForKind(item)}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter Guides by source"
            style={field}
            value={filter.sourceType}
            onChange={(event) => setFilter({ ...filter, sourceType: event.target.value })}
          >
            <option value="">All sources</option>
            <option value="managed">Managed</option>
            <option value="workspace-file">Workspace file</option>
          </select>
          <select
            aria-label="Filter Guides by loading"
            style={field}
            value={filter.loading}
            onChange={(event) => setFilter({ ...filter, loading: event.target.value })}
          >
            <option value="">All policies</option>
            <option value="always">Always</option>
            <option value="required-on-match">Required on match</option>
            <option value="on-demand">On demand</option>
          </select>
          <select
            aria-label="Filter Guides by state"
            style={field}
            value={filter.state}
            onChange={(event) => setFilter({ ...filter, state: event.target.value })}
          >
            <option value="">All states</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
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
            onSave={(patch) => update.mutate({ id: selected.id, projectId, ...patch } as never)}
            onDelete={() => remove.mutate({ id: selected.id, projectId })}
            onBind={(agentId, mode) => bind.mutate({ projectId, guideId: selected.id, agentId, mode })}
            onUnbind={(agentId) => unbind.mutate({ projectId, guideId: selected.id, agentId })}
          />
        ) : (
          <GuideForm
            value={draft}
            onChange={setDraft}
            submitLabel="Create Guide"
            pending={create.isPending}
            onSubmit={() =>
              create.mutate({
                projectId,
                ...draft,
                sourcePath: draft.sourceType === 'workspace-file' ? draft.sourcePath : null,
                managedContent: draft.sourceType === 'managed' ? draft.managedContent : null,
                isPublic: draft.isPublic,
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

function GuideEditor({
  guide,
  projectId: _projectId,
  agents,
  pending,
  onSave,
  onDelete,
  onBind,
  onUnbind,
}: {
  guide: Guide;
  projectId: string;
  agents: Array<{ id: string; name: string }>;
  pending: boolean;
  onSave: (patch: Record<string, unknown>) => void;
  onDelete: () => void;
  onBind: (agentId: string, mode: 'available' | 'required') => void;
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
    isPublic: guide.isPublic,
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
                    <select style={field} value={binding.mode} onChange={(event) => onBind(agent.id, event.target.value as 'available' | 'required')}>
                      <option value="available">Available</option>
                      <option value="required">Required</option>
                    </select>
                    <Button size="sm" disabled={pending} onClick={() => onUnbind(agent.id)}>
                      Remove
                    </Button>
                  </div>
                ) : (
                  <Button size="sm" disabled={pending} onClick={() => onBind(agent.id, 'available')}>
                    Attach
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
  onSubmit,
  onDelete,
}: {
  value: GuideDraft;
  onChange: (value: GuideDraft) => void;
  submitLabel: string;
  pending: boolean;
  onSubmit: () => void;
  onDelete?: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const validationError = validateDraft(value);
  const showValidationError = Boolean(
    value.name || value.sourcePath || value.managedContent || value.sourceType === 'workspace-file' || value.loading === 'required-on-match',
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
          Kind
          <select
            style={{ ...field, display: 'block', width: '100%', marginTop: 4 }}
            value={value.kind}
            onChange={(e) => onChange({ ...value, kind: e.target.value })}
          >
            {['project-instructions', 'sdd', 'specification', 'architecture', 'runbook', 'conventions', 'reference'].map((item) => (
              <option key={item} value={item}>
                {labelForKind(item)}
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
            <option value="required-on-match">Required on match</option>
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
      {value.loading === 'required-on-match' ? (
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
          <input type="checkbox" checked={value.isPublic} onChange={(event) => onChange({ ...value, isPublic: event.target.checked })} /> Public to project
          agents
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

function validateDraft(value: GuideDraft): string | null {
  if (!value.name.trim()) return 'Name is required.';
  if (value.sourceType === 'workspace-file' && !value.sourcePath.trim()) return 'Workspace path is required.';
  if (value.sourceType === 'managed' && !value.managedContent.trim()) return 'Markdown content is required.';
  const paths = split(value.paths);
  if (paths.some((path) => path.startsWith('/') || path.split(/[\\/]+/).includes('..'))) return 'Path globs must stay relative to the project workspace.';
  if (value.loading === 'required-on-match' && ![...split(value.intents), ...paths, ...split(value.tools)].length) {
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
  return { always: 'Always', 'required-on-match': 'Required on match', 'on-demand': 'On demand' }[value];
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
