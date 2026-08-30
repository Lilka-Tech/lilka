import { Activity, type CSSProperties, type SelectHTMLAttributes, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { useWorkspaceChrome } from '@/client/lilka/contexts/WorkspaceChromeContext';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { CodePageContent, CodePageProviders } from '@/client/lilka/features/code/CodePage';
import { CodeChatPanel } from '@/client/lilka/features/code/components/organisms/CodeChatPanel';
import { CoworkWorkspaceProvider } from '@/client/lilka/features/code/contexts/CoworkWorkspaceContext';
import { readCoworkDeepLink } from '@/client/lilka/features/code/utils/coworkDeepLink';
import type { TaskExecutionMessageLike, TaskLike } from '@/client/lilka/features/console/views/AgenciesView/execution-helpers';
import { LiveProgress } from '@/client/lilka/features/console/views/AgenciesView/LiveProgress';
import { AgencyTaskCreateForm } from '@/client/lilka/features/task-workflow/components/AgencyTaskCreateForm';
import { TaskExecutionHistory } from '@/client/lilka/features/task-workflow/components/TaskExecutionHistory';
import { trpc } from '@/client/lilka/service';
import { useActiveProject } from '../contexts/ActiveProjectContext';
import { useActiveProjectWork } from '../contexts/ActiveProjectWorkContext';
import { useWorkspaceSurfaceActive } from '../contexts/WorkspaceSurfaceActivityContext';
import type { ProjectScope } from '../types';

type CoworkCategory = 'chat' | 'tasks';

const codeSurfaceStyle: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
};

const RESPONSIVE_CSS = `
@media (max-width: 1200px) {
  [data-context-nav] { width: 52px !important; min-width: 52px !important; }
  [data-context-nav] [data-label], [data-context-nav] [data-count] { display: none; }
}
@media (max-width: 900px) {
  [data-resource-explorer] { display: none; }
}
`;

function ProjectCodePageContent() {
  const { scope } = useActiveProject();
  const [searchParams] = useSearchParams();
  const isWorkspaceSurfaceActive = useWorkspaceSurfaceActive();
  const [category, setCategory] = useState<CoworkCategory>(() => normalizeCoworkCategory(readCoworkDeepLink(searchParams).category));
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(() => readCoworkDeepLink(searchParams).selectedConversationId);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(() => readCoworkDeepLink(searchParams).selectedTaskId);
  const [creatingTask, setCreatingTask] = useState(false);
  const [listCollapsed, setListCollapsed] = useState(false);
  const [chatIsRunning, setChatIsRunning] = useState(false);
  const { setCodeSidebarHidden } = useWorkspaceChrome();
  const [unreadCompletedTaskIds, setUnreadCompletedTaskIds] = useState<Set<string>>(() => new Set());
  const previousTaskStatus = useRef(new Map<string, string>());
  const { publish: publishActiveWork } = useActiveProjectWork();
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery(
    { projectId: scope?.projectId ?? '00000000-0000-0000-0000-000000000000' },
    { enabled: Boolean(scope) && isWorkspaceSurfaceActive },
  );

  const tasks = tasksQuery.data ?? [];
  const hasRunningTask = tasks.some((task) => task.status === 'pending' || task.status === 'running');
  const hasUnreadTasks = unreadCompletedTaskIds.size > 0;
  const coworkCategories: ContextNavItem[] = [
    {
      id: 'chat',
      label: 'Chat',
      icon: 'Chat',
      status: chatIsRunning ? 'running' : undefined,
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: 'Check',
      status: hasRunningTask ? 'running' : hasUnreadTasks ? 'unread' : undefined,
    },
  ];

  useEffect(() => {
    if (isWorkspaceSurfaceActive) setCodeSidebarHidden(false);
  }, [isWorkspaceSurfaceActive, setCodeSidebarHidden]);

  useEffect(() => {
    const deepLink = readCoworkDeepLink(searchParams);
    setCategory(normalizeCoworkCategory(deepLink.category));
    setSelectedConversationId(deepLink.selectedConversationId);
    setSelectedTaskId(deepLink.selectedTaskId);
  }, [searchParams]);

  useEffect(() => {
    if (!isWorkspaceSurfaceActive) return;
    publishActiveWork(
      'code',
      category === 'chat'
        ? selectedConversationId
          ? { conversationId: selectedConversationId }
          : null
        : category === 'tasks' && selectedTaskId
          ? { taskId: selectedTaskId }
          : null,
    );
  }, [category, isWorkspaceSurfaceActive, publishActiveWork, selectedConversationId, selectedTaskId]);

  useEffect(() => {
    const nextStatuses = new Map(tasks.map((task) => [task.id, task.status]));
    const completedOutsideCurrentTask = tasks.filter((task) => {
      const before = previousTaskStatus.current.get(task.id);
      return (before === 'pending' || before === 'running') && ['completed', 'failed', 'cancelled'].includes(task.status) && task.id !== selectedTaskId;
    });
    if (completedOutsideCurrentTask.length > 0) {
      setUnreadCompletedTaskIds((current) => new Set([...current, ...completedOutsideCurrentTask.map((task) => task.id)]));
    }
    previousTaskStatus.current = nextStatuses;
  }, [selectedTaskId, tasks]);

  if (!scope) return null;

  const resetPanel = (nextCategory: CoworkCategory) => {
    setCategory(nextCategory);
    setSelectedConversationId(null);
    setSelectedTaskId(null);
    setCreatingTask(false);
    setListCollapsed(false);
  };

  const coworkPanel = (
    <CoworkPanel
      category={category}
      projectScope={scope}
      selectedConversationId={selectedConversationId}
      selectedTaskId={selectedTaskId}
      creatingTask={creatingTask}
      onSelectConversation={setSelectedConversationId}
      onSelectTask={(id) => {
        setSelectedTaskId(id);
        setUnreadCompletedTaskIds((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }}
      onCreateTask={() => setCreatingTask(true)}
      onTaskCreated={(id) => {
        setCreatingTask(false);
        setSelectedTaskId(id);
        void tasksQuery.refetch();
      }}
      listCollapsed={listCollapsed}
      onToggleList={() => setListCollapsed((collapsed) => !collapsed)}
      onChatStreamingChange={setChatIsRunning}
      onBack={() => {
        setSelectedConversationId(null);
        setSelectedTaskId(null);
        setCreatingTask(false);
        setListCollapsed(false);
      }}
    />
  );

  return (
    <CoworkWorkspaceProvider projectScope={scope} category={category} selectedConversationId={selectedConversationId} taskId={selectedTaskId}>
      <WorkspaceShell responsiveCss={RESPONSIVE_CSS}>
        <ContextNav items={coworkCategories} activeId={category} onSelect={(id) => resetPanel(id as CoworkCategory)} ariaLabel="Navegação do Cowork" />
        <div style={codeSurfaceStyle}>
          <CodePageContent projectScope={scope} coworkPanel={coworkPanel} filesPlacement="right" />
        </div>
      </WorkspaceShell>
    </CoworkWorkspaceProvider>
  );
}

/**
 * Owns Cowork's editor and PTY lifetime outside Activity. Hiding Cowork may
 * disconnect view effects/subscriptions for performance, while provider state
 * and server-side terminal sessions survive until the project really unmounts.
 */
export function PersistentProjectCodeSurface({ active, suspendWhenHidden = false }: { active: boolean; suspendWhenHidden?: boolean }) {
  const { scope } = useActiveProject();
  if (!scope) return null;

  return (
    <CodePageProviders key={scope.projectId} projectScope={scope}>
      {active || !suspendWhenHidden ? (
        <Activity mode={active ? 'visible' : 'hidden'}>
          <ProjectCodePageContent />
        </Activity>
      ) : null}
    </CodePageProviders>
  );
}

/** Standalone export retained for callers that do not manage persistence. */
export function ProjectCodePage() {
  const { scope } = useActiveProject();
  if (!scope) return null;
  return (
    <CodePageProviders projectScope={scope}>
      <ProjectCodePageContent />
    </CodePageProviders>
  );
}

interface CoworkPanelProps {
  category: CoworkCategory;
  projectScope: ProjectScope;
  selectedConversationId: string | null;
  selectedTaskId: string | null;
  creatingTask: boolean;
  listCollapsed: boolean;
  onSelectConversation: (id: string | null) => void;
  onSelectTask: (id: string) => void;
  onCreateTask: () => void;
  onTaskCreated: (id: string) => void;
  onToggleList: () => void;
  onChatStreamingChange: (isStreaming: boolean) => void;
  onBack: () => void;
}

function CoworkPanel({
  category,
  projectScope,
  selectedConversationId,
  selectedTaskId,
  creatingTask,
  listCollapsed,
  onSelectConversation,
  onSelectTask,
  onCreateTask,
  onTaskCreated,
  onToggleList,
  onChatStreamingChange,
  onBack,
}: CoworkPanelProps) {
  const hasDetail = category === 'chat' ? selectedConversationId !== null : Boolean(selectedTaskId || creatingTask);
  const showList = !hasDetail || !listCollapsed;
  return (
    <div style={{ display: 'flex', minWidth: 0, minHeight: 0 }}>
      {showList &&
        (category === 'chat' ? (
          <ConversationList projectId={projectScope.projectId} selectedId={selectedConversationId} onOpen={onSelectConversation} />
        ) : (
          <TaskList projectId={projectScope.projectId} selectedId={selectedTaskId} onOpen={onSelectTask} onCreate={onCreateTask} />
        ))}
      {category === 'chat' && selectedConversationId !== null && (
        <CodeChatPanel
          dock="left"
          projectScope={projectScope}
          harnessConversationId={selectedConversationId || undefined}
          onBack={onBack}
          onToggleList={onToggleList}
          listCollapsed={listCollapsed}
          onStreamingChange={onChatStreamingChange}
          resizable={false}
        />
      )}
      {category === 'tasks' && (selectedTaskId || creatingTask) && (
        <TaskDetail
          projectScope={projectScope}
          taskId={selectedTaskId}
          creating={creatingTask}
          listCollapsed={listCollapsed}
          onToggleList={onToggleList}
          onBack={onBack}
          onTaskCreated={onTaskCreated}
        />
      )}
    </div>
  );
}

const workspaceSelectStyle: CSSProperties = {
  width: '100%',
  height: 28,
  appearance: 'none',
  padding: '0 27px 0 8px',
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg)',
  color: 'var(--lk-fg)',
  fontFamily: 'var(--lk-ff)',
  fontSize: 10.5,
  outline: 'none',
  cursor: 'pointer',
};

function WorkspaceSelect({ children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div style={{ position: 'relative', minWidth: 0 }}>
      <select {...props} style={workspaceSelectStyle}>
        {children}
      </select>
      <Icon name="Chev" size="sm" style={{ position: 'absolute', right: 8, top: 8, width: 11, height: 11, color: 'var(--lk-fg-3)', pointerEvents: 'none' }} />
    </div>
  );
}

export function WorkspaceChangesView({ projectId }: { projectId: string }) {
  const utils = trpc.useUtils();
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId }, { refetchInterval: 15_000 });
  const repositories = worktrees.data?.repositories ?? [];
  const [selectedRepositoryPath, setSelectedRepositoryPath] = useState('');
  const fallbackSelection = useMemo(() => {
    if (!repositories.length) return null;
    const members = repositories.map((repository) => repository.worktrees.find((worktree) => worktree.isMain) ?? repository.worktrees[0]).filter(Boolean);
    return members.length === repositories.length ? { version: 1 as const, members } : null;
  }, [repositories]);
  const selection = useMemo(() => {
    if (!repositories.length) return null;
    const storedMembers = worktrees.data?.selection?.members ?? [];
    const members = repositories
      .map(
        (repository) =>
          storedMembers.find((member) => member.repositoryPath === repository.repositoryPath) ??
          fallbackSelection?.members.find((member) => member.repositoryPath === repository.repositoryPath),
      )
      .filter((member): member is NonNullable<typeof member> => Boolean(member));
    return members.length === repositories.length ? { version: 1 as const, members } : null;
  }, [fallbackSelection, repositories, worktrees.data?.selection?.members]);
  const activeRepository = repositories.find((repository) => repository.repositoryPath === selectedRepositoryPath) ?? repositories[0] ?? null;
  const activeMember = activeRepository
    ? (selection?.members.find((member) => member.repositoryPath === activeRepository.repositoryPath) ?? activeRepository.worktrees[0] ?? null)
    : null;
  const setSelection = trpc.worktreeRouter.setProjectWorkspace.useMutation({
    onSuccess: async () => utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId }),
  });
  const changes = trpc.worktreeRouter.queryWorkspaceChanges.useQuery(
    { projectId, selection: selection ?? { version: 1, members: [] }, repositoryPath: activeRepository?.repositoryPath },
    { enabled: Boolean(selection?.members.length && activeRepository), refetchInterval: 10_000 },
  );
  const visibleChanges = (changes.data?.changes ?? []).filter(
    (change) => change.repositoryId === activeRepository?.repositoryPath || change.repositoryRelativePath === activeRepository?.repositoryRelativePath,
  );

  const choose = (repositoryPath: string, worktreePath: string) => {
    if (!selection) return;
    const member = repositories
      .find((repository) => repository.repositoryPath === repositoryPath)
      ?.worktrees.find((worktree) => worktree.worktreePath === worktreePath);
    if (!member) return;
    setSelection.mutate({
      projectId,
      selection: {
        version: 1,
        members: selection.members.map((current) => (current.repositoryPath === repositoryPath ? member : current)),
      },
    });
  };

  return (
    <aside
      style={{
        flex: 1,
        width: '100%',
        minWidth: 0,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        borderRight: '1px solid var(--lk-border)',
        background: 'var(--lk-bg-2)',
      }}
      aria-label="Revisão do workspace"
    >
      <ChangesPanel
        changes={visibleChanges}
        isLoading={worktrees.isLoading || changes.isLoading}
        error={(worktrees.error ?? changes.error) as Error | null}
        emptyTitle="Worktree limpo"
        emptyDescription="Não há alterações staged, unstaged ou untracked neste worktree."
        showHeader={false}
        showRepositoryGroups={false}
        onSendLineComment={(comment) => {
          window.dispatchEvent(new CustomEvent('lilka:broker:add-review-to-chat', { detail: comment }));
        }}
      />
      <footer
        style={{
          display: 'grid',
          gridTemplateColumns: repositories.length > 1 ? 'minmax(0, 0.9fr) minmax(0, 1.1fr)' : 'minmax(0, 1fr)',
          gap: 6,
          padding: 7,
          borderTop: '1px solid var(--lk-border)',
          background: 'var(--lk-bg-2)',
          flexShrink: 0,
        }}
      >
        {repositories.length > 1 ? (
          <WorkspaceSelect
            id="workspace-changes-repository"
            aria-label="Repositório"
            title="Repositório"
            value={activeRepository?.repositoryPath ?? ''}
            onChange={(event) => setSelectedRepositoryPath(event.target.value)}
          >
            {repositories.map((repository) => (
              <option key={repository.repositoryPath} value={repository.repositoryPath}>
                {repository.repositoryRelativePath}
              </option>
            ))}
          </WorkspaceSelect>
        ) : null}
        <WorkspaceSelect
          id="workspace-changes-branch"
          aria-label="Branch"
          title="Branch"
          value={activeMember?.worktreePath ?? ''}
          disabled={!activeRepository}
          onChange={(event) => activeRepository && choose(activeRepository.repositoryPath, event.target.value)}
        >
          {activeRepository?.worktrees.map((worktree) => (
            <option key={worktree.worktreePath} value={worktree.worktreePath}>
              {worktree.branch || 'detached'}
              {worktree.isMain ? ' · principal' : ''}
            </option>
          ))}
        </WorkspaceSelect>
      </footer>
    </aside>
  );
}

function normalizeCoworkCategory(category: string): CoworkCategory {
  return category === 'tasks' ? 'tasks' : 'chat';
}

function ConversationList({ projectId, selectedId, onOpen }: { projectId: string; selectedId: string | null; onOpen: (id: string | null) => void }) {
  const [search, setSearch] = useState('');
  const conversationsQuery = trpc.conversationRouter.queryConversations.useQuery({ projectId });
  const conversations = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (conversationsQuery.data ?? []).filter(
      (conversation) => !conversation.archived && (!term || `${conversation.title ?? ''} ${conversation.targetName ?? ''}`.toLowerCase().includes(term)),
    );
  }, [conversationsQuery.data, search]);

  return (
    <ResourceExplorer
      title="Chats"
      icon="Chat"
      count={conversations.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar chats..."
      onCreateClick={() => onOpen('')}
      createLabel="Novo chat"
    >
      {conversationsQuery.isLoading && (
        <InlineStatus compact icon="Refresh">
          Carregando...
        </InlineStatus>
      )}
      {conversations.map((conversation) => (
        <ResourceListItem
          key={conversation.id}
          id={conversation.id}
          name={conversation.title ?? 'Sem título'}
          isActive={conversation.id === selectedId}
          onSelect={onOpen}
        />
      ))}
      {!conversationsQuery.isLoading && conversations.length === 0 && (
        <EmptyState
          icon="Chat"
          title={search ? 'Nenhum resultado' : 'Nenhum chat'}
          description={search ? 'Ajuste a busca.' : 'Crie um chat para conversar com um agente deste projeto.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

function TaskList({
  projectId,
  selectedId,
  onOpen,
  onCreate,
}: {
  projectId: string;
  selectedId: string | null;
  onOpen: (id: string) => void;
  onCreate: () => void;
}) {
  const [search, setSearch] = useState('');
  const tasksQuery = trpc.taskRouter.queryTasks.useQuery({ projectId });
  const tasks = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (tasksQuery.data ?? []).filter((task) => !term || `${task.input ?? ''} ${task.type}`.toLowerCase().includes(term));
  }, [tasksQuery.data, search]);
  return (
    <ResourceExplorer
      title="Tasks"
      icon="Check"
      count={tasks.length}
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Buscar tasks..."
      onCreateClick={onCreate}
      createLabel="Nova task"
    >
      {tasksQuery.isLoading && (
        <InlineStatus compact icon="Refresh">
          Carregando...
        </InlineStatus>
      )}
      {tasks.map((task) => (
        <ResourceListItem
          key={task.id}
          id={task.id}
          name={task.input ?? `Task ${task.type}`}
          description={task.type}
          isActive={task.id === selectedId}
          onSelect={onOpen}
          badges={[taskStatusLabel(task.status)]}
        />
      ))}
      {!tasksQuery.isLoading && tasks.length === 0 && (
        <EmptyState
          icon="Check"
          title={search ? 'Nenhum resultado' : 'Nenhuma task'}
          description={search ? 'Ajuste a busca.' : 'Crie uma task para acompanhar a execução neste projeto.'}
          density="panel"
        />
      )}
    </ResourceExplorer>
  );
}

function TaskDetail({
  projectScope,
  taskId,
  creating,
  listCollapsed,
  onToggleList,
  onBack,
  onTaskCreated,
}: {
  projectScope: ProjectScope;
  taskId: string | null;
  creating: boolean;
  listCollapsed: boolean;
  onToggleList: () => void;
  onBack: () => void;
  onTaskCreated: (id: string) => void;
}) {
  const taskQuery = trpc.taskRouter.queryTaskById.useQuery(
    { id: taskId ?? '00000000-0000-0000-0000-000000000000' },
    {
      enabled: Boolean(taskId),
      refetchInterval: (query) => (['pending', 'running'].includes(query.state.data?.status ?? '') ? 500 : false),
    },
  );
  const timelineQuery = trpc.taskRouter.queryTaskExecutionTimeline.useQuery(
    { taskId: taskId ?? '' },
    { enabled: Boolean(taskId), refetchInterval: taskId ? 500 : false },
  );
  const [agencyId, setAgencyId] = useState(projectScope.linkedAgencies[0]?.id ?? '');
  const task = taskQuery.data;
  return (
    <aside
      className="lk-code-chat-panel"
      style={{
        width: 400,
        minWidth: 320,
        maxWidth: 'min(100%, 680px)',
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--lk-bg-2)',
        borderRight: '1px solid var(--lk-border)',
        overflow: 'auto',
      }}
      aria-label={creating ? 'Nova task' : 'Andamento da task'}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          minHeight: 42,
          padding: '6px 8px',
          borderBottom: '1px solid var(--lk-border)',
          flexShrink: 0,
        }}
      >
        <Button
          variant="ghost"
          size="sm"
          onClick={onToggleList}
          iconOnly
          aria-label={listCollapsed ? 'Mostrar lista de tasks' : 'Recolher lista de tasks'}
          title={listCollapsed ? 'Mostrar lista' : 'Recolher lista'}
          style={{ marginLeft: 0 }}
        >
          <Icon name={listCollapsed ? 'PanelLeftOpen' : 'PanelLeftClose'} size="sm" />
        </Button>
        <Button variant="ghost" size="sm" onClick={onBack} iconOnly aria-label="Fechar task" title="Fechar task" style={{ marginLeft: 'auto' }}>
          <Icon name="X" size="sm" />
        </Button>
      </div>
      {creating ? (
        <div style={{ padding: 12 }}>
          {projectScope.linkedAgencies.length > 1 && (
            <label
              style={{
                display: 'grid',
                gap: 6,
                marginBottom: 10,
                fontSize: 11,
                color: 'var(--lk-fg-3)',
              }}
            >
              Agência
              <select value={agencyId} onChange={(event) => setAgencyId(event.target.value)} className="lk-input">
                <option value="">Selecione uma agência</option>
                {projectScope.linkedAgencies.map((agency) => (
                  <option key={agency.id} value={agency.id}>
                    {agency.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {agencyId ? (
            <AgencyTaskCreateForm
              agencyId={agencyId}
              projectId={projectScope.projectId}
              repositoryPath={projectScope.project.localFolderPath}
              inline
              onCreated={(createdTask) => onTaskCreated(createdTask.id)}
            />
          ) : (
            <EmptyState icon="Check" title="Vincule uma agência" description="Adicione uma agência ao projeto antes de criar uma task." density="panel" />
          )}
        </div>
      ) : taskQuery.isLoading ? (
        <InlineStatus compact icon="Refresh" style={{ margin: 16 }}>
          Carregando task...
        </InlineStatus>
      ) : task ? (
        <div style={{ padding: 16, display: 'grid', gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginBottom: 4 }}>STATUS</div>
            <strong style={{ fontSize: 14 }}>{taskStatusLabel(task.status)}</strong>
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--lk-fg-3)', marginBottom: 4 }}>SOLICITAÇÃO</div>
            <p
              style={{
                margin: 0,
                fontSize: 13,
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
              }}
            >
              {task.input || 'Sem descrição'}
            </p>
          </div>
          {task.stepExecutions?.length ? (
            <TaskExecutionHistory
              records={(timelineQuery.data?.task.stepExecutions ?? task.stepExecutions) as NonNullable<TaskLike['stepExecutions']>}
              messages={(timelineQuery.data?.messages ?? []) as TaskExecutionMessageLike[]}
              historyError={timelineQuery.error?.message}
              originalTaskInput={task.input}
              agentFinalReport={task.agentFinalReport}
              task={task as TaskLike}
              agencyName={projectScope.linkedAgencies.find((agency) => agency.id === task.agencyId)?.name}
              liveExecution={
                <LiveProgress
                  lines={[]}
                  records={(task.stepExecutions ?? []).map((record) => ({
                    stepName: record.stepName,
                    parentStepId: record.parentStepId,
                  }))}
                  status={task.status}
                />
              }
            />
          ) : (
            <InlineStatus compact icon="Clock">
              Aguardando atividade dos agentes...
            </InlineStatus>
          )}
        </div>
      ) : (
        <EmptyState icon="Check" title="Task não encontrada" description="Ela pode ter sido removida." density="panel" />
      )}
    </aside>
  );
}

function taskStatusLabel(status: string): string {
  return (
    (
      {
        pending: 'Pendente',
        running: 'Executando',
        completed: 'Concluída',
        failed: 'Erro',
        cancelled: 'Cancelada',
      } as Record<string, string>
    )[status] ?? status
  );
}
