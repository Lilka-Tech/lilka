import type { inferRouterOutputs } from '@trpc/server';
import { type CSSProperties, type ReactNode, type SelectHTMLAttributes, useEffect, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { trpc } from '@/client/lilka/service';
import type { AppRouter } from '@/client/lilka/trpc/server';

type ProjectWorktrees = inferRouterOutputs<AppRouter>['worktreeRouter']['listProjectWorktrees'];
export type SwitcherRepository = ProjectWorktrees['repositories'][number];
type WorktreeDescriptor = SwitcherRepository['worktrees'][number];

/** Human-friendly label for a worktree, distinguishing the primary checkout. */
export function worktreeLabel(worktree: WorktreeDescriptor): string {
  if (worktree.isMain) return 'principal';
  const segment = worktree.worktreePath.split(/[/\\]/).filter(Boolean).pop() ?? worktree.worktreePath;
  return segment;
}

export type CreateWorktreeRequest = { repositoryPath: string; baseBranch: string; branchName?: string };

/**
 * Cowork workspace switcher for the changes sidebar. Owns the tRPC/editor wiring
 * and delegates rendering to {@link WorkspaceSwitcherView}.
 *
 * Single-repository projects render a compact inline selector; multi-repository
 * projects expand into a vertical, Zed-style list where the worktree and branch
 * axes are shown side by side and a new worktree can be created from a base
 * branch. Selection is staged locally and committed with "Aplicar".
 */
export function CoworkWorkspaceSwitcher({ projectId }: { projectId: string }) {
  const { openFiles, openTerminals, isWriting } = useEditor();
  const utils = trpc.useUtils();
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId }, { staleTime: 1_000 });
  const repositories = worktrees.data?.repositories ?? [];
  const [paths, setPaths] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!repositories.length) return;
    setPaths(
      Object.fromEntries(
        repositories.map((repository) => [
          repository.repositoryPath,
          worktrees.data?.selection?.members.find((member) => member.repositoryPath === repository.repositoryPath)?.worktreePath ??
            repository.worktrees.find((member) => member.isMain)?.worktreePath ??
            repository.worktrees[0]?.worktreePath ??
            '',
        ]),
      ),
    );
  }, [repositories, worktrees.data?.selection?.members]);

  const setWorkspace = trpc.worktreeRouter.setProjectWorkspace.useMutation({
    onSuccess: () => utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId }),
  });
  const createWorktree = trpc.worktreeRouter.createProjectWorktree.useMutation({
    onSuccess: async (member) => {
      await utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId });
      handleWorktreeCreated(member.repositoryPath, member.worktreePath);
    },
  });

  const confirmSwitch = () => {
    const dirtyCount = openFiles.filter((file) => file.isDirty).length;
    if (!dirtyCount && !openTerminals.length) return true;
    return window.confirm(`Trocar workspace com ${dirtyCount} arquivo(s) não salvo(s) e ${openTerminals.length} terminal(is) aberto(s)?`);
  };

  const commit = (repositoryPath: string, worktreePath: string) => {
    if (isWriting || !confirmSwitch()) return;
    const member = repositories
      .find((repository) => repository.repositoryPath === repositoryPath)
      ?.worktrees.find((candidate) => candidate.worktreePath === worktreePath);
    if (member) setWorkspace.mutate({ projectId, selection: { version: 1, members: [member] } });
  };

  const apply = () => {
    if (isWriting || !confirmSwitch()) return;
    const members = repositories
      .map((repository) => repository.worktrees.find((member) => member.worktreePath === paths[repository.repositoryPath]))
      .filter((member): member is NonNullable<typeof member> => Boolean(member));
    if (members.length !== repositories.length) return;
    setWorkspace.mutate({ projectId, selection: { version: 1, members } });
  };

  // Single-repository projects apply immediately on change; multi-repo projects
  // stage the change and wait for "Aplicar".
  const select = (repositoryPath: string, worktreePath: string) => {
    if (repositories.length === 1) commit(repositoryPath, worktreePath);
    setPaths((current) => ({ ...current, [repositoryPath]: worktreePath }));
  };

  // Auto-select a freshly created worktree so it becomes the staged (multi) or
  // active (single) choice for its repository.
  function handleWorktreeCreated(repositoryPath: string, worktreePath: string) {
    setPaths((current) => ({ ...current, [repositoryPath]: worktreePath }));
    if (repositories.length === 1) commit(repositoryPath, worktreePath);
  }

  if (!repositories.length) return null;

  return (
    <WorkspaceSwitcherView
      repositories={repositories}
      selectedPaths={paths}
      disabled={isWriting || setWorkspace.isPending}
      applyLabel={isWriting ? 'Salvando…' : 'Aplicar'}
      creatingRepositoryPath={createWorktree.isPending ? (createWorktree.variables?.repositoryPath ?? null) : null}
      createError={createWorktree.error?.message ?? null}
      onSelectWorktree={select}
      onApply={apply}
      onCreateWorktree={(request) => createWorktree.mutate({ projectId, ...request })}
    />
  );
}

/**
 * Presentational workspace switcher. Renders the compact single-repo selector or
 * the expandable multi-repo, Zed-style list with separate worktree/branch axes
 * and inline worktree creation. Stateless beyond local UI toggles.
 */
export function WorkspaceSwitcherView({
  repositories,
  selectedPaths,
  disabled,
  applyLabel,
  creatingRepositoryPath,
  createError,
  onSelectWorktree,
  onApply,
  onCreateWorktree,
}: {
  repositories: SwitcherRepository[];
  selectedPaths: Record<string, string>;
  disabled: boolean;
  applyLabel: string;
  creatingRepositoryPath: string | null;
  createError: string | null;
  onSelectWorktree: (repositoryPath: string, worktreePath: string) => void;
  onApply: () => void;
  onCreateWorktree: (request: CreateWorktreeRequest) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!repositories.length) return null;

  return (
    <div style={switcherBarStyle}>
      <Icon name="Git" size="sm" style={{ flexShrink: 0, color: 'var(--lk-fg-3)' }} />
      {repositories.length === 1 ? (
        <RepositoryWorkspaceRow
          repository={repositories[0]}
          selectedWorktreePath={selectedPaths[repositories[0].repositoryPath] ?? ''}
          disabled={disabled}
          layout="inline"
          creating={creatingRepositoryPath === repositories[0].repositoryPath}
          createError={createError}
          onSelectWorktree={(worktreePath) => onSelectWorktree(repositories[0].repositoryPath, worktreePath)}
          onCreateWorktree={onCreateWorktree}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
          <div style={switcherHeaderStyle}>
            <Button size="sm" variant="ghost" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded} style={{ minWidth: 0 }}>
              <Icon name={expanded ? 'Chev' : 'ChevR'} size="sm" style={{ marginRight: 4 }} />
              Workspaces · {repositories.length} repos
            </Button>
            {expanded ? (
              <Button size="sm" onClick={onApply} disabled={disabled}>
                {applyLabel}
              </Button>
            ) : null}
          </div>
          {expanded ? (
            <ul style={switcherListStyle} aria-label="Workspaces por repositório">
              {repositories.map((repository) => (
                <li key={repository.repositoryPath} style={repositoryRowStyle}>
                  <span style={repositoryNameStyle} title={repository.repositoryRelativePath}>
                    {repository.repositoryRelativePath}
                  </span>
                  <RepositoryWorkspaceRow
                    repository={repository}
                    selectedWorktreePath={selectedPaths[repository.repositoryPath] ?? ''}
                    disabled={disabled}
                    layout="grid"
                    creating={creatingRepositoryPath === repository.repositoryPath}
                    createError={creatingRepositoryPath === repository.repositoryPath ? createError : null}
                    onSelectWorktree={(worktreePath) => onSelectWorktree(repository.repositoryPath, worktreePath)}
                    onCreateWorktree={onCreateWorktree}
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  );
}

/**
 * Per-repository control exposing the worktree and branch axes (Zed-style) plus
 * an inline "new worktree" affordance. In `inline` layout the two selects sit in
 * the compact single-repo bar; in `grid` layout they align into the multi-repo
 * list columns.
 */
function RepositoryWorkspaceRow({
  repository,
  selectedWorktreePath,
  disabled,
  layout,
  creating: pending,
  createError,
  onSelectWorktree,
  onCreateWorktree,
}: {
  repository: SwitcherRepository;
  selectedWorktreePath: string;
  disabled: boolean;
  layout: 'inline' | 'grid';
  creating: boolean;
  createError: string | null;
  onSelectWorktree: (worktreePath: string) => void;
  onCreateWorktree: (request: CreateWorktreeRequest) => void;
}) {
  const selectedWorktree = repository.worktrees.find((worktree) => worktree.worktreePath === selectedWorktreePath) ?? null;
  const [showForm, setShowForm] = useState(false);

  const containerStyle: CSSProperties =
    layout === 'grid'
      ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) auto', gap: 6, alignItems: 'center', minWidth: 0 }
      : { display: 'flex', gap: 6, alignItems: 'center', minWidth: 0, flex: 1 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: layout === 'inline' ? 1 : undefined }}>
      <div style={containerStyle}>
        <AxisSelect
          icon="Split"
          aria-label={`Worktree de ${repository.repositoryRelativePath}`}
          disabled={disabled || pending}
          value={selectedWorktreePath}
          onChange={(event) => onSelectWorktree(event.target.value)}
        >
          {repository.worktrees.map((worktree) => (
            <option key={worktree.worktreePath} value={worktree.worktreePath}>
              {worktreeLabel(worktree)}
              {worktree.managed ? ' · gerenciado' : ''}
            </option>
          ))}
        </AxisSelect>
        <AxisSelect
          icon="Branch"
          aria-label={`Branch de ${repository.repositoryRelativePath}`}
          // A worktree is a fixed checkout: its branch is derived, not editable
          // here. New branches are chosen through the "new worktree" flow.
          disabled
          value={selectedWorktree?.branch ?? ''}
        >
          <option value={selectedWorktree?.branch ?? ''}>{selectedWorktree?.branch || 'detached'}</option>
        </AxisSelect>
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          aria-label={`Criar worktree em ${repository.repositoryRelativePath}`}
          title="Criar novo worktree"
          disabled={disabled || pending}
          onClick={() => setShowForm((value) => !value)}
        >
          <Icon name={showForm ? 'X' : 'Plus'} size="sm" />
        </Button>
      </div>
      {showForm ? (
        <NewWorktreeForm
          repository={repository}
          pending={pending}
          error={createError}
          onCancel={() => setShowForm(false)}
          onCreate={(baseBranch, branchName) => onCreateWorktree({ repositoryPath: repository.repositoryPath, baseBranch, branchName })}
        />
      ) : null}
    </div>
  );
}

/** Inline form to create a worktree from a base branch with an optional name. */
function NewWorktreeForm({
  repository,
  pending,
  error,
  onCancel,
  onCreate,
}: {
  repository: SwitcherRepository;
  pending: boolean;
  error: string | null;
  onCancel: () => void;
  onCreate: (baseBranch: string, branchName?: string) => void;
}) {
  const [baseBranch, setBaseBranch] = useState(repository.branches[0] ?? '');
  const [branchName, setBranchName] = useState('');

  return (
    <div style={newWorktreeFormStyle}>
      <AxisSelect
        icon="Branch"
        aria-label="Branch base do novo worktree"
        disabled={pending}
        value={baseBranch}
        onChange={(event) => setBaseBranch(event.target.value)}
      >
        {repository.branches.map((branch) => (
          <option key={branch} value={branch}>
            {branch}
          </option>
        ))}
      </AxisSelect>
      <input
        style={newWorktreeInputStyle}
        aria-label="Nome da nova branch (opcional)"
        placeholder="nome (opcional)"
        value={branchName}
        disabled={pending}
        onChange={(event) => setBranchName(event.target.value)}
      />
      <Button size="sm" disabled={pending || !baseBranch} onClick={() => onCreate(baseBranch, branchName.trim() || undefined)}>
        {pending ? 'Criando…' : 'Criar'}
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={onCancel}>
        Cancelar
      </Button>
      {error ? (
        <span role="alert" style={{ flexBasis: '100%', color: 'var(--lk-danger, #e5484d)', fontSize: 10.5 }}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

/** Single-axis select with a leading glyph and trailing chevron. */
function AxisSelect({ icon, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { icon: IconName; children: ReactNode }) {
  return (
    <div style={{ position: 'relative', minWidth: 0, display: 'flex', alignItems: 'center' }}>
      <Icon name={icon} size="sm" style={{ position: 'absolute', left: 7, width: 11, height: 11, color: 'var(--lk-fg-3)', pointerEvents: 'none' }} />
      <select {...props} style={axisSelectStyle}>
        {children}
      </select>
      <Icon name="Chev" size="sm" style={{ position: 'absolute', right: 7, width: 11, height: 11, color: 'var(--lk-fg-3)', pointerEvents: 'none' }} />
    </div>
  );
}

const switcherBarStyle: CSSProperties = {
  minHeight: 32,
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  padding: '3px 6px',
  display: 'flex',
  gap: 6,
  alignItems: 'flex-start',
  flexShrink: 0,
};

const switcherHeaderStyle: CSSProperties = {
  position: 'sticky',
  top: 0,
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 6,
  background: 'var(--lk-bg-2)',
  paddingBottom: 4,
};

const switcherListStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  maxHeight: 260,
  overflowY: 'auto',
  paddingRight: 2,
  margin: 0,
  paddingLeft: 0,
  listStyle: 'none',
};

const repositoryRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(96px, 168px) minmax(0, 1fr)',
  gap: 8,
  alignItems: 'start',
  minWidth: 0,
};

const repositoryNameStyle: CSSProperties = {
  fontSize: 10.5,
  color: 'var(--lk-fg-2)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  lineHeight: '28px',
};

const axisSelectStyle: CSSProperties = {
  width: '100%',
  height: 28,
  appearance: 'none',
  padding: '0 24px 0 24px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 10.5,
  outline: 'none',
  cursor: 'pointer',
  textOverflow: 'ellipsis',
};

const newWorktreeFormStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
  alignItems: 'center',
  padding: '6px 8px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg)',
};

const newWorktreeInputStyle: CSSProperties = {
  flex: 1,
  minWidth: 96,
  height: 28,
  padding: '0 8px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 10.5,
  outline: 'none',
};
