import { type CSSProperties, useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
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
  revisions: Array<{ version: number; contentHash: string; createdAt: string }>;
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

export function HarnessGuidesContent() {
  const { scope } = useActiveProject();
  const projectId = scope?.projectId ?? '';
  const utils = trpc.useUtils();
  const query = trpc.guideRouter.listGuides.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const agentsQuery = trpc.agentRouter.queryAgentsByProject.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [filter, setFilter] = useState({ kind: '', sourceType: '', loading: '', state: '' });
  const invalidate = () => utils.guideRouter.listGuides.invalidate({ projectId });
  const create = trpc.guideRouter.createGuide.useMutation({
    onSuccess: (guide) => {
      setDraft(emptyDraft);
      setSelectedId(guide.id);
      void invalidate();
    },
  });
  const update = trpc.guideRouter.updateGuide.useMutation({ onSuccess: () => void invalidate() });
  const remove = trpc.guideRouter.deleteGuide.useMutation({
    onSuccess: () => {
      setSelectedId(null);
      void invalidate();
    },
  });
  const bind = trpc.guideRouter.bindGuide.useMutation({ onSuccess: () => void invalidate() });
  const unbind = trpc.guideRouter.unbindGuide.useMutation({ onSuccess: () => void invalidate() });
  const guides = (query.data ?? []) as Guide[];
  const visibleGuides = guides.filter(
    (guide) =>
      (!filter.kind || guide.kind === filter.kind) &&
      (!filter.sourceType || guide.sourceType === filter.sourceType) &&
      (!filter.loading || guide.loading === filter.loading) &&
      (!filter.state || (filter.state === 'active' ? guide.isActive : !guide.isActive)),
  );
  const selected = useMemo(() => guides.find((guide) => guide.id === selectedId) ?? null, [guides, selectedId]);
  const error = create.error ?? update.error ?? remove.error ?? query.error;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 0.8fr) minmax(360px, 1.5fr)', gap: 12, minHeight: 0 }}>
      <section style={{ border: '1px solid var(--lk-border)', borderRadius: 8, background: 'var(--lk-panel)', padding: 12 }}>
        <h2 style={{ margin: '0 0 4px', fontSize: 13 }}>Project Guides</h2>
        <p style={{ margin: '0 0 12px', color: 'var(--lk-fg-3)', fontSize: 11.5 }}>Instructions and reference material available to this project's agents.</p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 10 }}>
          <select aria-label="Filter Guides by type" style={field} value={filter.kind} onChange={(event) => setFilter({ ...filter, kind: event.target.value })}>
            <option value="">All types</option>
            {['project-instructions', 'sdd', 'specification', 'architecture', 'runbook', 'conventions', 'reference'].map((item) => (
              <option key={item}>{item}</option>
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
                {guide.kind} · {guide.loading} · ~{guide.estimatedTokens} tokens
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
    .split(',')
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        <label>
          Kind
          <select
            style={{ ...field, display: 'block', width: '100%', marginTop: 4 }}
            value={value.kind}
            onChange={(e) => onChange({ ...value, kind: e.target.value })}
          >
            {['project-instructions', 'sdd', 'specification', 'architecture', 'runbook', 'conventions', 'reference'].map((item) => (
              <option key={item}>{item}</option>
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
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <label>
            Intents
            <input
              style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
              value={value.intents ?? ''}
              onChange={(e) => onChange({ ...value, intents: e.target.value })}
              placeholder="deploy, rollback"
            />
          </label>
          <label>
            Path globs
            <input
              style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
              value={value.paths ?? ''}
              onChange={(e) => onChange({ ...value, paths: e.target.value })}
              placeholder="infra/**"
            />
          </label>
          <label>
            Tools
            <input
              style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 4 }}
              value={value.tools ?? ''}
              onChange={(e) => onChange({ ...value, tools: e.target.value })}
              placeholder="deploy_service"
            />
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
      <div style={{ display: 'flex', gap: 8 }}>
        <Button size="sm" disabled={pending || !value.name.trim()} onClick={onSubmit}>
          {submitLabel}
        </Button>
        {onDelete ? (
          <Button size="sm" disabled={pending} onClick={onDelete}>
            Delete
          </Button>
        ) : null}
      </div>
    </div>
  );
}
